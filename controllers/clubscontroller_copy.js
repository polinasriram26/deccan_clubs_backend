const Club = require("../models/clubs_mongo");
const ClubMembers = require("../models/club_members");
const Posts = require("../models/posts");
const RequirementResponses = require("../models/requirement_response");
const PostLikes = require("../models/postLikes");
const PostViews = require("../models/postViews");
const UserDetails = require("../models/user_details");
const { S3Client, DeleteObjectCommand } = require("@aws-sdk/client-s3");
const { uploadToS3 } = require("../utils/s3Upload");
const { mainDbPool } = require("../db");
const { getProducer } = require("../config/kafka");
const redis = require("../config/redis");
const s3 = new S3Client({
  region: process.env.AWS_REGION,
  credentials: {
    accessKeyId: process.env.AWS_ACCESS_KEY,
    secretAccessKey: process.env.AWS_SECRET_KEY,
  },
});

//Clubs
const saveClub = async (req, res) => {
  try {
    const { id, name, status } = req.body;

    let club;

    // 🔹 UPDATE FLOW
    if (id) {
      club = await Club.findById(id);

      if (!club) {
        return res.status(404).json({
          success: false,
          message: "Club not found",
        });
      }

      // update basic fields
      if (name !== undefined) club.name = name;
      if (status !== undefined) club.status = status;
    } else {
      // 🔹 CREATE FLOW
      if (!name) {
        return res.status(400).json({
          success: false,
          message: "Name is required",
        });
      }

      club = new Club({
        name,
        status: status ?? 0,
        profile_images: [],
      });
    }

    // 🔹 HANDLE IMAGE UPLOADS
    if (req.files && req.files.length > 0) {
      const existingCount = club.profile_images.length;
      const newCount = req.files.length;

      if (existingCount + newCount > 5) {
        return res.status(400).json({
          success: false,
          message: `Max 5 images allowed. Already have ${existingCount}`,
        });
      }

      // upload all images to S3
      const uploadedUrls = [];

      for (const file of req.files) {
        const fileUrl = await uploadToS3(file, "clubs/images");
        uploadedUrls.push(fileUrl);
      }

      // append (not replace)
      club.profile_images.push(...uploadedUrls);
    }

    await club.save();

    return res.status(200).json({
      success: true,
      message: id ? "Club updated successfully" : "Club created successfully",
      data: club,
    });
  } catch (error) {
    console.error("Error saving club:", error);
    return res.status(500).json({
      success: false,
      message: "Internal server error",
    });
  }
};



const getClubs = async (req, res) => {
  try {
    const id = req.body?.id;
    const user_id = req.user.id;

    let clubs;

    // 🔑 CACHE KEYS
    const clubKey = id ? `club:${id}` : "clubs:all";
    const userClubKey = `user:clubs:${user_id}`;

    // ======================================================
    // 🔹 1. GET CLUBS (CACHE FIRST)
    // ======================================================
    const cachedClubs = await redis.get(clubKey);

    if (cachedClubs) {
      clubs = JSON.parse(cachedClubs);
    } else {
      if (id) {
        clubs = await Club.findOne({ id });

        if (!clubs) {
          return res.status(200).json({
            success: false,
            message: "Club not found",
          });
        }

        clubs = clubs.toObject();
      } else {
        const data = await Club.find({}).sort({ createdAt: -1 }).lean();
        clubs = data;
      }

      // 🔥 store in cache
      await redis.set(
        clubKey,
        JSON.stringify(clubs),
        "EX",
        id ? 300 : 600 // single: 5min, list: 10min
      );
    }

    // ======================================================
    // 🔹 2. GET USER JOINED CLUBS (CACHE FIRST)
    // ======================================================
    let joinedClubIds;

    const cachedUserClubs = await redis.get(userClubKey);

    if (cachedUserClubs) {
      joinedClubIds = new Set(JSON.parse(cachedUserClubs));
    } else {
      const joinedClubs = await ClubMembers.find({
        user_id,
        status: 0,
      }).lean();

      const ids = joinedClubs.map((c) => c.club_id);

      joinedClubIds = new Set(ids);

      // 🔥 cache user memberships
      await redis.set(userClubKey, JSON.stringify(ids), "EX", 300); // 5 min
    }

    // ======================================================
    // 🔹 3. MERGE isjoined (NO CHANGE IN RESPONSE)
    // ======================================================
    if (id) {
      clubs = {
        ...clubs,
        isjoined: joinedClubIds.has(clubs.id),
      };
    } else {
      clubs = clubs.map((club) => ({
        ...club,
        isjoined: joinedClubIds.has(club.id),
      }));
    }

    return res.status(200).json({
      success: true,
      message: id ? "Club fetched successfully" : "Clubs fetched successfully",
      data: id ? clubs : clubs,
      count: id ? 1 : clubs.length,
    });
  } catch (error) {
    console.error("Error fetching clubs:", error);
    return res.status(500).json({
      success: false,
      message: "Internal server error",
      error:
        process.env.NODE_ENV === "development"
          ? error.message
          : undefined,
    });
  }
};

const deleteClubImage = async (req, res) => {
  try {
    const { club_id, image_url } = req.body;

    const club = await Club.findById(club_id);

    if (!club) {
      return res.status(404).json({
        success: false,
        message: "Club not found",
      });
    }

    if (!club.profile_images.includes(image_url)) {
      return res.status(400).json({
        success: false,
        message: "Image not found in club",
      });
    }

    // 🔹 Extract S3 key from URL
    const urlParts = image_url.split(".amazonaws.com/");
    const key = urlParts[1];

    // 🔹 Delete from S3
    await s3.send(
      new DeleteObjectCommand({
        Bucket: process.env.S3_BUCKET_NAME,
        Key: key,
      }),
    );

    // 🔹 Remove from DB
    club.profile_images = club.profile_images.filter(
      (img) => img !== image_url,
    );

    await club.save();

    return res.json({
      success: true,
      message: "Image deleted successfully",
    });
  } catch (error) {
    console.error("Delete image error:", error);
    return res.status(500).json({
      success: false,
      message: "Internal server error",
    });
  }
};

const joinClub = async (req, res) => {
  try {
    const user_id = req.user.id;
    const { club_id } = req.body;

    if (!club_id) {
      return res.status(400).json({
        success: false,
        message: "club_id is required",
      });
    }

    // 🔹 check existing membership
    const existing = await ClubMembers.findOne({ user_id, club_id });

    // ✅ already active
    if (existing && existing.status === 0) {
      return res.status(200).json({
        success: false,
        message: "User already joined this club",
      });
    }

    // ✅ re-join (was inactive)
    if (existing && existing.status === 1) {
      existing.status = 0;
      await existing.save();
      await Club.findOneAndUpdate(
        { id: club_id },
        { $inc: { total_members: 1 } },
      );
      return res.status(200).json({
        success: true,
        message: "Re-joined club successfully",
        data: existing,
      });
    }

    // 🔹 create new membership
    const newMember = new ClubMembers({
      user_id,
      club_id,
      status: 0,
    });

    await newMember.save();
    await Club.findOneAndUpdate(
      { id: club_id },
      { $inc: { total_members: 1 } },
    );
    await UserDetails.findOneAndUpdate(
      { user_id: user_id },
      { $inc: { clubs_joined: 1 } },
      { upsert: true },
    );

    return res.status(200).json({
      success: true,
      message: "Joined club successfully",
      data: newMember,
    });
  } catch (error) {
    console.error("Join club error:", error);

    if (error.code === 11000) {
      return res.status(400).json({
        success: false,
        message: "Already joined (duplicate)",
      });
    }

    return res.status(500).json({
      success: false,
      message: "Internal server error",
    });
  }
};

const leaveClub = async (req, res) => {
  try {
    const user_id = req.user.id;
    const { club_id } = req.body;

    if (!club_id) {
      return res.status(400).json({
        success: false,
        message: "club_id is required",
      });
    }

    // 🔹 find membership
    const membership = await ClubMembers.findOne({
      user_id,
      club_id,
    });

    if (!membership) {
      return res.status(200).json({
        success: false,
        message: "User is not part of this club",
      });
    }

    // 🔹 already left
    if (membership.status === 1) {
      return res.status(200).json({
        success: false,
        message: "User already left this club",
      });
    }
    const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);

    // 🔹 2. Validate post
    const post = await Posts.findOne({
      club_id: club_id,
      user_id: user_id,
      status: 0,
      created_at: { $gte: sevenDaysAgo },
    });
    if (post)
      return res
        .status(200)
        .json({
          success: false,
          message: "Active Requirement Posts Found Cannot leave",
        });
    // 🔹 update status (soft delete)
    membership.status = 1;
    await membership.save();
    await Club.findOneAndUpdate(
      { id: club_id },
      { $inc: { total_members: -1 } },
    );
    await UserDetails.findOneAndUpdate(
      { user_id: user_id },
      { $inc: { clubs_joined: -1 } },
      { upsert: true },
    );
    return res.status(200).json({
      success: true,
      message: "Left club successfully",
    });
  } catch (error) {
    console.error("Leave club error:", error);

    return res.status(500).json({
      success: false,
      message: "Internal server error",
    });
  }
};

//Posts

const savePost = async (req, res) => {
  try {
    const user_id = req.user.id;
    const { id, club_id, type, title, description } = req.body;

    // 🔹 validation
    if (!type || !["update", "requirement"].includes(type)) {
      return res.status(400).json({
        success: false,
        message: "type must be 'update' or 'requirement'",
      });
    }

    if (!title) {
      return res.status(400).json({
        success: false,
        message: "title is required",
      });
    }
    const club = await Club.findOne({ id: club_id, status: 0 });

    if (!club) {
      return res.status(404).json({
        message: "Club not found or inactive",
      });
    }
    let post;

    if (id) {
      post = await Posts.findOne({ id });

      if (!post) {
        return res.status(404).json({
          success: false,
          message: "Post not found",
        });
      }

      // only owner can update
      if (post.user_id !== user_id) {
        return res.status(403).json({
          success: false,
          message: "Unauthorized",
        });
      }
      if (type !== post.type)
        return res
          .status(400)
          .json({ success: false, message: "Type cannot be changed" });
      if (title !== undefined) post.title = title;
      if (description !== undefined) post.description = description;
    } else {
      if (!club_id) {
        return res.status(400).json({
          success: false,
          message: "club_id is required",
        });
      }
      const membership = await ClubMembers.findOne({
        user_id,
        club_id,
        status: 0,
        blocked_status: 0,
      });

      if (!membership) {
        return res.status(403).json({
          success: false,
          message: "Access denied: not an active member or blocked",
        });
      }
      post = new Posts({
        club_id,
        user_id,
        type,
        title,
        description,
        images: [],
      });
    }

    if (type === "update" && req.files && req.files.length > 0) {
      const existingCount = post.images.length;
      const newCount = req.files.length;

      if (existingCount + newCount > 5) {
        return res.status(400).json({
          success: false,
          message: `Max 5 images allowed. Already have ${existingCount}`,
        });
      }

      const uploadedUrls = [];

      for (const file of req.files) {
        const fileUrl = await uploadToS3(file, "posts/images");
        uploadedUrls.push(fileUrl);
      }

      post.images.push(...uploadedUrls);
    }

    const result = await post.save();

    if (!id) {
      const producer = await getProducer();
      await producer.send({
        topic: "post-events",
        messages: [
          {
            key: `post-${post.id}`,
            value: JSON.stringify({
              event: "POST_CREATED",
              post_id: post.id,
              club_id: post.club_id,
              user_id: post.user_id,
              type: post.type,
              created_at: result.created_at,
            }),
          },
        ],
      });
    }
    return res.status(200).json({
      success: true,
      message: id ? "Post updated successfully" : "Post created successfully",
      data: post,
    });
  } catch (error) {
    console.error("Save post error:", error);

    return res.status(500).json({
      success: false,
      message: "Internal server error",
    });
  }
};

const getTimeAgo = (date) => {
  const now = new Date();
  const seconds = Math.floor((now - new Date(date)) / 1000);

  if (seconds < 60) return `${seconds} sec ago`;

  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} min ago`;

  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} hour${hours > 1 ? "s" : ""} ago`;

  const days = Math.floor(hours / 24);
  if (days < 7) return `${days} day${days > 1 ? "s" : ""} ago`;

  // older → show date
  const d = new Date(date);
  const options = { day: "2-digit", month: "short", year: "numeric" };

  return d.toLocaleDateString("en-GB", options); // 12 Jan 2026
};

const getClubPosts = async (req, res) => {
  try {
    const user_id = req.user.id;
    const { club_id, page = 1, limit = 10, type, last_record_id } = req.body;

    if (!club_id) {
      return res.status(400).json({
        success: false,
        message: "club_id is required",
      });
    }

    // 🔹 check club (no cache needed)
    const club = await Club.findOne({ id: club_id, status: 0 });
    if (!club) {
      return res.status(404).json({
        success: false,
        message: "Club not found",
      });
    }

    // 🔹 check membership (no cache)
    const membership = await ClubMembers.findOne({
      user_id,
      club_id,
      status: 0,
      blocked_status: 0,
    });

    // ======================================================
    // 🔑 CACHE KEY (NO USER ID)
    // ======================================================
    const cacheKey = `clubPosts:${club_id}:page:${page}:type:${type || "all"}`;

    let basePosts;

    // ======================================================
    // 🔹 1. GET BASE POSTS FROM CACHE
    // ======================================================
    const cached = await redis.get(cacheKey);

    if (cached) {
      basePosts = JSON.parse(cached);
    } else {
      let posts;

      if (membership) {
        let data = { club_id, status: 0 };

        if (type && ["requirement", "update"].includes(type)) {
          data.type = type;
        }

        if (last_record_id) {
          data.id = { $lt: last_record_id };
        }

        posts = await Posts.find(data)
          .sort({ created_at: -1 })
          .limit(parseInt(limit))
          .lean();
      } else {
        posts = await Posts.find({ club_id, status: 0 })
          .sort({ created_at: -1 })
          .limit(4)
          .lean();
      }

      // 🔹 fetch user details (MySQL)
      const userIds = [...new Set(posts.map((p) => p.user_id))];

      let userMap = {};

      if (userIds.length > 0) {
        const [users] = await mainDbPool.query(
          `SELECT id, first_name AS full_name, profile, designation, company_name
           FROM endusers 
           WHERE id IN (?)`,
          [userIds],
        );

        userMap = users.reduce((acc, user) => {
          acc[user.id] = user;
          return acc;
        }, {});
      }

      // 🔹 build basePosts (NO user flags)
      basePosts = posts.map((post) => ({
        ...post,
        posted_by: userMap[post.user_id] || null,
        time_ago: getTimeAgo(post.created_at),
      }));

      // 🔥 store in Redis (ONLY page 1 recommended)
      if (page == 1) {
        await redis.set(cacheKey, JSON.stringify(basePosts), "EX", 60);
      }
    }

    // ======================================================
    // 🔹 2. FETCH USER-SPECIFIC FLAGS
    // ======================================================
    const postIds = basePosts.map((p) => p.id);

    const requirementPostIds = basePosts
      .filter((p) => p.type === "requirement")
      .map((p) => p.id);

    const [LikedPosts, Responded] = await Promise.all([
      PostLikes.find(
        { post_id: { $in: postIds }, user_id },
        { post_id: 1 }
      ),
      RequirementResponses.find(
        { post_id: { $in: requirementPostIds }, user_id },
        { post_id: 1 }
      ),
    ]);

    const likedSet = new Set(LikedPosts.map((p) => p.post_id));
    const respondedSet = new Set(Responded.map((p) => p.post_id));

    // ======================================================
    // 🔹 3. FINAL MERGE (NO RESPONSE CHANGE)
    // ======================================================
    const finalPosts = basePosts.map((post) => ({
      ...post,
      isLiked: likedSet.has(post.id),
      isResponded: respondedSet.has(post.id),
    }));

    return res.json({
      success: true,
      is_member: !!membership,
      data: finalPosts,
    });
  } catch (error) {
    console.error("Get club posts error:", error);

    return res.status(500).json({
      success: false,
      message: "Internal server error",
    });
  }
};
// const markInterest = async (req, res) => {
//   try {
//     const user_id = req.user.id; // from token
//     const { post_id } = req.body;

//     if (!post_id) {
//       return res.status(400).json({
//         success: false,
//         message: "post_id is required",
//       });
//     }

//     // ======================================================
//     // 🔹 1. Fetch user from MySQL (trusted source)
//     // ======================================================
//     const [users] = await mainDbPool.execute(
//       `SELECT first_name AS full_name, email, CONCAT(phone_country_code,phone_number) AS phone_number, designation
//        FROM endusers
//        WHERE id = ?`,
//       [user_id]
//     );
//     if (!users.length) {
//       return res.status(400).json({
//         success: false,
//         message: "User not found",
//       });
//     }

//     const user = users[0];

//     // 🔹 optional validation
//     if (!user.full_name || !user.phone_number) {
//       return res.status(400).json({
//         success: false,
//         message: "Please update your profile before submitting interest",
//       });
//     }

//     // ======================================================
//     // 🔹 2. Validate post (Mongo)
//     // ======================================================
//     const post = await Posts.findOne({ id: post_id, status: 0 });

//     if (!post || post.type !== "requirement") {
//       return res.status(400).json({
//         success: false,
//         message: "Requirement post not found",
//       });
//     }
//     if(post.user_id===user_id){
//       return res.status(200).json({
//         success: false,
//         message: "posted by you,cannot mark intrest",
//       });
//     }
//     // ======================================================
//     // 🔹 3. Insert (UPSERT → prevents duplicates)
//     // ======================================================
//     const result = await RequirementResponses.updateOne(
//       { post_id, user_id },
//       {
//         $setOnInsert: {
//           post_id,
//           user_id,
//           full_name: user.full_name,
//           email: user.email,
//           phone_number: user.phone_number,
//           designation: user.designation,
//         },
//       },
//       { upsert: true }
//     );

//     if (result.upsertedCount === 0) {
//       return res.status(200).json({
//         success: true,
//         message: "Already submitted interest",
//       });
//     }

//     // ======================================================
//     // 🔹 4. Increment counter (Mongo)
//     // ======================================================
//     await Posts.updateOne(
//       { id: post_id },
//       { $inc: { interest_count: 1 } }
//     );

//     // ======================================================
//     // 🔹 5. Response
//     // ======================================================
//     return res.status(200).json({
//       success: true,
//       message: "Interest submitted successfully",
//     });

//   } catch (error) {
//     console.error("Interest API error:", error);

//     return res.status(500).json({
//       success: false,
//       message: "Internal server error",
//     });
//   }
// };
// const toggleLike = async (req, res) => {
//   try {
//     const user_id = req.user.id;
//     const { post_id } = req.body;

//     const existing = await PostLikes.findOne({ post_id, user_id });

//     if (existing) {
//       await PostLikes.deleteOne({ post_id, user_id });

//       await Posts.updateOne(
//         { id: post_id },
//         { $inc: { like_count: -1 } }
//       );

//       return res.json({ success: true, liked: false });
//     }

//     await PostLikes.create({ post_id, user_id });

//     await Posts.updateOne(
//       { id: post_id },
//       { $inc: { like_count: 1 } }
//     );

//     return res.json({ success: true, liked: true });

//   } catch (error) {
//     console.error(error);
//     return res.status(500).json({ message: "Error" });
//   }
// };
const getRequirementResponses = async (req, res) => {
  try {
    const user_id = req.user.id;
    const { post_id, page = 1, limit = 20, last_record_id } = req.body;

    if (!post_id) {
      return res.status(400).json({
        success: false,
        message: "post_id is required",
      });
    }

    // ======================================================
    // 🔹 1. Validate post + ownership
    // ======================================================
    const post = await Posts.findOne({ id: post_id, status: 0 });

    if (!post || post.type !== "requirement") {
      return res.status(404).json({
        success: false,
        message: "Requirement post not found",
      });
    }

    if (post.user_id !== user_id) {
      return res.status(403).json({
        success: false,
        message: "Unauthorized access",
      });
    }

    // ======================================================
    // 🔹 2. Pagination
    // ======================================================
    const skip = (page - 1) * limit;
    let data = {
      post_id,
    };
    if (last_record_id) {
      data.id = { $lt: last_record_id };
    }
    const responses = await RequirementResponses.find(data)
      .sort({ created_at: -1 })
      .skip(skip)
      .limit(parseInt(limit))
      .lean();
    if (responses.length === 0) {
      return res.status(200).json({ success: true, data: [] });
    }
    // ======================================================
    // 🔹 3. Total count (for pagination UI)
    // ======================================================
    const total = await RequirementResponses.countDocuments({ post_id });
    const userIds = [...new Set(responses.map((b) => Number(b.user_id)))];
    const [userdetails] = await mainDbPool.query(
      `SELECT id,first_name AS full_name,email,
                                                 CONCAT(phone_country_code,phone_number) AS phone,
                                                 profile,designation
                                                 FROM endusers
                                                 WHERE id IN (?)`,
      [userIds],
    );
    // ======================================================
    // 🔹 4. Format response (optional time_ago)
    // ======================================================
    const getTimeAgo = (date) => {
      const now = new Date();
      const seconds = Math.floor((now - new Date(date)) / 1000);

      if (seconds < 60) return `${seconds} sec ago`;

      const minutes = Math.floor(seconds / 60);
      if (minutes < 60) return `${minutes} min ago`;

      const hours = Math.floor(minutes / 60);
      if (hours < 24) return `${hours} hour${hours > 1 ? "s" : ""} ago`;

      const days = Math.floor(hours / 24);
      if (days < 7) return `${days} day${days > 1 ? "s" : ""} ago`;

      return new Date(date).toLocaleDateString("en-GB", {
        day: "2-digit",
        month: "short",
        year: "numeric",
      });
    };

    const finalData = responses.map((r) => ({
      ...r,
      full_name: userdetails.find((u) => u.id == r.user_id).full_name || null,
      email: userdetails.find((u) => u.id == r.user_id).email || null,
      phone_number: userdetails.find((u) => u.id == r.user_id).phone || null,
      designation:
        userdetails.find((u) => u.id == r.user_id).designation || null,
      profile: userdetails.find((u) => u.id == r.user_id).profile || null,
      time_ago: getTimeAgo(r.created_at),
    }));

    // ======================================================
    // 🔹 5. Response
    // ======================================================
    return res.json({
      success: true,
      total,
      page: parseInt(page),
      limit: parseInt(limit),
      has_more: skip + responses.length < total,
      data: finalData,
    });
  } catch (error) {
    console.error("Get responses error:", error);

    return res.status(500).json({
      success: false,
      message: "Internal server error",
    });
  }
};

//Kafka
const markInterest = async (req, res) => {
  try {
    const user_id = req.user.id;
    const { post_id } = req.body;

    if (!post_id) {
      return res.status(400).json({
        success: false,
        message: "post_id is required",
      });
    }

    // 🔹 1. Fetch user (MySQL)
    const [users] = await mainDbPool.execute(
      `SELECT first_name AS full_name, email, CONCAT(phone_country_code,phone_number) AS phone_number, designation 
       FROM endusers 
       WHERE id = ?`,
      [user_id],
    );

    if (!users.length) {
      return res.status(400).json({
        success: false,
        message: "User not found",
      });
    }

    const user = users[0];

    if (!user.full_name || !user.phone_number) {
      return res.status(400).json({
        success: false,
        message: "Please update your profile",
      });
    }
    const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);

    // 🔹 2. Validate post
    const post = await Posts.findOne({
      id: post_id,
      status: 0,
      created_at: { $gte: sevenDaysAgo },
    });
    console.log(post);
    if (!post || post.type !== "requirement") {
      return res.status(400).json({
        success: false,
        message: "Requirement post not found or expired",
      });
    }

    if (post.user_id === user_id) {
      return res.status(400).json({
        success: false,
        message: "Cannot mark interest on your own post",
      });
    }
    const rawRequirement = post.title || "";

    const normalizedRequirements = post.title ? [post.title] : [];
    const producer = await getProducer();
    console.log("normalizedRequirements", normalizedRequirements);
    const result = await producer.send({
      topic: "requirement_interest",
      messages: [
        {
          key: `${post_id}-${user_id}`, // idempotency key
          value: JSON.stringify({
            post_id,
            user_id,
            requirement: normalizedRequirements,
            club_id: post.club_id,
            timestamp: Date.now(),
          }),
        },
      ],
    });
    console.log(result);
    return res.status(200).json({
      success: true,
      message: "Interest submitted (processing async)",
    });
  } catch (error) {
    console.error("Interest API error:", error);

    return res.status(500).json({
      success: false,
      message: "Internal server error",
    });
  }
};
const toggleLike = async (req, res) => {
  try {
    const user_id = req.user.id;
    const { post_id } = req.body;

    let action;

    try {
      // 🔥 Try to insert directly
      await PostLikes.create({ post_id, user_id });
      action = "like";
    } catch (err) {
      // 🔥 Duplicate → already liked → so unlike
      if (err.code === 11000) {
        await PostLikes.deleteOne({ post_id, user_id });
        action = "unlike";
      } else {
        throw err;
      }
    }

    // 🔥 Kafka event
    const producer = await getProducer();

    const result = await producer.send({
      topic: "post_likes",
      messages: [
        {
          key: `${post_id}-${user_id}`,
          value: JSON.stringify({
            post_id,
            user_id,
            action,
            timestamp: Date.now(),
          }),
        },
      ],
    });
    console.log(result);
    return res.json({
      success: true,
      liked: action === "like",
    });
  } catch (error) {
    console.error(error);
    return res.status(500).json({ message: "Error" });
  }
};
const addView = async (req, res) => {
  try {
    const user_id = req.user.id;
    const { post_id } = req.body;

    if (!post_id) {
      return res.status(400).json({
        success: false,
        message: "post_id is required",
      });
    }

    // 🔥 SEND EVENT TO KAFKA (NO DB WRITE HERE)
    const producer = await getProducer();

    const result = await producer.send({
      topic: "post_views",
      messages: [
        {
          key: String(post_id), // 🔥 important for partitioning
          value: JSON.stringify({
            post_id,
            user_id,
            timestamp: new Date(),
          }),
        },
      ],
    });

    console.log(result);

    return res.json({
      success: true,
      message: "View recorded (async)",
    });
  } catch (error) {
    console.error("View API error:", error);

    return res.status(500).json({
      success: false,
      message: "Internal server error",
    });
  }
};

module.exports = {
  saveClub,
  getClubs,
  deleteClubImage,
  joinClub,
  leaveClub,
  savePost,
  markInterest,
  getClubPosts,
  toggleLike,
  getRequirementResponses,
  addView,
};
