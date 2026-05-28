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
const getNextSequence = require("../utils/getNextSequence");
const localConnection = require("../mongodb");

const generateShareLink = (post) => {
  const raw = `ClubPosts-${post.club_id}-${post.id}`;
  
  const encoded = Buffer.from(raw)
    .toString("base64")
    .replace(/\+/g, "-") // replace +
    .replace(/\//g, "_") // replace /
    .replace(/=+$/, ""); // remove = padding

  return `/share/${encoded}`;
};
const generateClubShareLink = (club_id) => {
  const raw = `Club-${club_id}`;
  
  const encoded = Buffer.from(raw)
    .toString("base64")
    .replace(/\+/g, "-") // replace +
    .replace(/\//g, "_") // replace /
    .replace(/=+$/, ""); // remove = padding

  return `/share/${encoded}`;
};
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
    const { id, name, status, description } = req.body;

    let club;

    // =========================
    // 🔹 UPDATE FLOW
    // =========================
    if (id) {
      club = await Club.findOne({ id });

      if (!club) {
        return res.status(404).json({
          success: false,
          message: "Club not found",
        });
      }

      if (name !== undefined) club.name = name;
      if (status !== undefined) club.status = status;
      if (description !== undefined) club.description = description;

    } else {
      // =========================
      // 🔹 CREATE FLOW
      // =========================
      if (!name) {
        return res.status(400).json({
          success: false,
          message: "Name is required",
        });
      }

      club = new Club({
        name,
        status: status ?? 0,
        description,
        profile_images: [],
        icon: "", // 🔥 single image
      });
    }

    // =========================
    // 🔹 HANDLE PROFILE IMAGES (ARRAY)
    // =========================
// =========================
// 🔥 HANDLE PROFILE (SINGLE → ARRAY REPLACE)
// =========================
if (req.files?.images && req.files.images.length > 0) {
  const file = req.files.images[0];

  const profileUrl = await uploadToS3(file, "clubs/profile");

  // 🔥 replace entire array with single image
  club.profile_images = [profileUrl];
}

    // =========================
    // 🔥 HANDLE ICON (SINGLE IMAGE)
    // =========================
    if (req.files?.icon && req.files.icon.length > 0) {
      const file = req.files.icon[0];

      const iconUrl = await uploadToS3(file, "clubs/icon");

      // 🔥 replace existing icon
      club.icon = iconUrl;
    }
    if (req.files?.share_image && req.files.share_image.length > 0) {
      const file = req.files.share_image[0];

      const share_imageUrl = await uploadToS3(file, "clubs/share-images");

      // 🔥 replace existing icon
      club.share_image = share_imageUrl;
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
    const id = req.body?.id; // id from request body (as per your requirement)
    const user_id = req.user.id;
    let clubs;

    if (id) {
      // Get single club
      clubs = await Club.findOne({ id });
      // .select('name status profile_images createdAt updatedAt'); // add more fields if needed

      if (!clubs) {
        return res.status(404).json({
          success: false,
          message: "Club not found",
        });
      }
    } else {
      // Get all clubs
      clubs = await Club.find({}).sort({ createdAt: -1 }); // newest first
    }

    // Optional: Add full image URL if you store only filename/path in DB
    // Example: If your S3 URLs are already full, skip this
    /*
    if (Array.isArray(clubs)) {
      clubs = clubs.map(club => ({
        ...club.toObject(),
        profile_images: club.profile_images.map(img => 
          img.startsWith('http') ? img : `${process.env.IMAGE_BASE_URL}${img}`
        )
      }));
    } else if (clubs) {
      clubs = {
        ...clubs.toObject(),
        profile_images: clubs.profile_images.map(img => 
          img.startsWith('http') ? img : `${process.env.IMAGE_BASE_URL}${img}`
        )
      };
    }
    */
    const joinedClubs = await ClubMembers.find({ user_id, status: 0 }).lean();

    const joinedClubIds = new Set(joinedClubs.map((c) => c.club_id));

//     if (id) {
//       clubs = {
//         ...clubs.toObject(),
//         isjoined: joinedClubIds.has(clubs.id),
//       };
//     } else {
//   clubs = clubs.map((club) => ({
//     ...(club.toObject?.() || club),
//     isjoined: joinedClubIds.has(club.id),
//   }));

//   // 🔥 JOINED FIRST SORT
//   clubs.sort((a, b) => {
//     if (a.isjoined !== b.isjoined) {
//       return a.isjoined ? -1 : 1;
//     }

//     return new Date(b.createdAt) - new Date(a.createdAt);
//   });
// }
// Helper function
const attachMemberImages = async (club) => {
  // latest 5 joined members
  const latestMembers = await ClubMembers.find({
    club_id: club.id,
    status: 0,
  })
    .sort({ createdAt: -1 })
    .limit(5)
    .lean();

  const memberIds = latestMembers.map((m) => m.user_id);

  let member_images = null;

  if (memberIds.length > 0) {
    // Fetch profiles from SQL
    const [users] = await mainDbPool.query(
      `
      SELECT id, profile
      FROM endusers
      WHERE id IN (?)
      `,
      [memberIds]
    );

    // Preserve latest join order
    const userMap = new Map(
      users.map((u) => [
        String(u.id),
        u.profile
          ?u.profile
          : null,
      ])
    );

    const orderedImages = memberIds
      .map((id) => userMap.get(String(id)))
      .filter((img) => img) // remove null/empty
      .slice(0, 3);

    member_images = orderedImages.length > 0 ? orderedImages : null;
  }
 let share_link = club.share_link;
  if (!share_link) {
    share_link = generateClubShareLink(club.id);

    // save in mongo
    await Club.updateOne(
      { _id: club._id },
      {
        $set: {
          share_link,
        },
      }
    );
    // update local object too
    club.share_link = share_link;
  }
  const BASE_URL = process.env.SHARE_BASE_URL;
  return {
    ...(club.toObject?.() || club),
    isjoined: joinedClubIds.has(club.id),
    member_images,
    share_link: club.share_link
      ? `${BASE_URL}${club.share_link}`
      : null,
  };
};

if (id) {
  clubs = await attachMemberImages(clubs);
} else {
  clubs = await Promise.all(
    clubs.map(async (club) => {
      return await attachMemberImages(club);
    })
  );

  // JOINED FIRST SORT
  clubs.sort((a, b) => {
    if (a.isjoined !== b.isjoined) {
      return a.isjoined ? -1 : 1;
    }

    return new Date(b.createdAt) - new Date(a.createdAt);
  });
}
    return res.status(200).json({
      success: true,
      message: id ? "Club fetched successfully" : "Clubs fetched successfully",
      data: id ? clubs : clubs, // single object or array
      count: id ? 1 : clubs.length,
    });
  } catch (error) {
    console.error("Error fetching clubs:", error);
    return res.status(500).json({
      success: false,
      message: "Internal server error",
      error: process.env.NODE_ENV === "development" ? error.message : undefined,
    });
  }
};

const deleteClubImage = async (req, res) => {
  try {
    const { club_id, image_url } = req.body;

    const club = await Club.findOne({id:club_id});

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
      await UserDetails.findOneAndUpdate(
        { user_id: user_id },
        { $inc: { clubs_joined: 1 } },
        { upsert: true },
      );
      return res.status(200).json({
        success: true,
        message: "Joined  successfully",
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
    const newId = await getNextSequence(localConnection,"user_details_id");
    await UserDetails.findOneAndUpdate(
      { user_id: user_id },
      { $inc: { clubs_joined: 1 },
    $setOnInsert: { id: newId }, },
      { upsert: true },
    );

    return res.status(200).json({
      success: true,
      message: "Joined successfully",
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
    const fourteenDaysAgo = new Date(Date.now() - 14 * 24 * 60 * 60 * 1000);

    // 🔹 2. Validate post
    const post = await Posts.findOne({
      club_id: club_id,
      user_id: user_id,
      status: 0,
      active: 0,
      type:"requirement",
      created_at: { $gte: fourteenDaysAgo },
    });
    if (post)
      return res.status(200).json({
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

      const newPostId = await getNextSequence(localConnection,"posts");
      let data={id:newPostId,club_id}
      post = new Posts({
        id: newPostId,
        club_id,
        user_id,
        type,
        title,
        description,
        images: [],
        share_link:await generateShareLink(data)
      });
    }

    if (type === "update") {
      // 🔴 Case 1: New images uploaded → REPLACE
      if (req.files && req.files.length > 0) {
        if (req.files.length > 5) {
          return res.status(400).json({
            success: false,
            message: "Max 5 images allowed",
          });
        }

        const uploadedUrls = [];

        for (const file of req.files) {
          const fileUrl = await uploadToS3(file, "clubs/posts/images");
          uploadedUrls.push(fileUrl);
        }

        // 🔥 REPLACE existing images
        post.images = uploadedUrls;
      }

      // 🔴 Case 2: Explicit remove images
      // frontend sends: images = "null" OR images = ""
      else if (req.body.images === "null" || req.body.images === "") {
        post.images = [];
      }

      // 🟢 Case 3: No files + no images field → DO NOTHING (keep existing)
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
// const savePost = async (req, res) => {
//   try {
//     const user_id = req.user.id;
//     const { id, club_id, type, title, description } = req.body;

//     // 🔹 validation
//     if (!type || !["update", "requirement"].includes(type)) {
//       return res.status(400).json({
//         success: false,
//         message: "type must be 'update' or 'requirement'",
//       });
//     }

//     if (!title) {
//       return res.status(400).json({
//         success: false,
//         message: "title is required",
//       });
//     }
//     const club = await Club.findOne({ id: club_id, status: 0 });

//     if (!club) {
//       return res.status(404).json({
//         message: "Club not found or inactive",
//       });
//     }
//     let post;

//     if (id) {
//       post = await Posts.findOne({ id });

//       if (!post) {
//         return res.status(404).json({
//           success: false,
//           message: "Post not found",
//         });
//       }

//       // only owner can update
//       if (post.user_id !== user_id) {
//         return res.status(403).json({
//           success: false,
//           message: "Unauthorized",
//         });
//       }
//       if (type !== post.type)
//         return res
//           .status(400)
//           .json({ success: false, message: "Type cannot be changed" });
//       if (title !== undefined) post.title = title;
//       if (description !== undefined) post.description = description;
//     } else {
//       if (!club_id) {
//         return res.status(400).json({
//           success: false,
//           message: "club_id is required",
//         });
//       }
//       const membership = await ClubMembers.findOne({
//         user_id,
//         club_id,
//         status: 0,
//         blocked_status: 0,
//       });

//       if (!membership) {
//         return res.status(403).json({
//           success: false,
//           message: "Access denied: not an active member or blocked",
//         });
//       }
//       post = new Posts({
//         club_id,
//         user_id,
//         type,
//         title,
//         description,
//         images: [],
//       });
//     }

//     if (type === "update") {
//       // 🔴 Case 1: New images uploaded → REPLACE
//       if (req.files && req.files.length > 0) {
//         if (req.files.length > 5) {
//           return res.status(400).json({
//             success: false,
//             message: "Max 5 images allowed",
//           });
//         }

//         const uploadedUrls = [];

//         for (const file of req.files) {
//           const fileUrl = await uploadToS3(file, "clubs/posts/images");
//           uploadedUrls.push(fileUrl);
//         }

//         // 🔥 REPLACE existing images
//         post.images = uploadedUrls;
//       }

//       // 🔴 Case 2: Explicit remove images
//       // frontend sends: images = "null" OR images = ""
//       else if (req.body.images === "null" || req.body.images === "") {
//         post.images = [];
//       }

//       // 🟢 Case 3: No files + no images field → DO NOTHING (keep existing)
//     }

//     const result = await post.save();

//     if (!id) {
//       const producer = await getProducer();
//       await producer.send({
//         topic: "post-events",
//         messages: [
//           {
//             key: `post-${post.id}`,
//             value: JSON.stringify({
//               event: "POST_CREATED",
//               post_id: post.id,
//               club_id: post.club_id,
//               user_id: post.user_id,
//               type: post.type,
//               created_at: result.created_at,
//             }),
//           },
//         ],
//       });
//     }
//     return res.status(200).json({
//       success: true,
//       message: id ? "Post updated successfully" : "Post created successfully",
//       data: post,
//     });
//   } catch (error) {
//     console.error("Save post error:", error);

//     return res.status(500).json({
//       success: false,
//       message: "Internal server error",
//     });
//   }
// };
// const getpost = async (req, res) => {
//   try {
//     let { code } = req.params;

//     // restore base64 format
//     code = code
//       .replace(/-/g, "+")
//       .replace(/_/g, "/");

//     // add padding back
//     while (code.length % 4) {
//       code += "=";
//     }

//     const decoded = Buffer.from(code, "base64").toString("utf-8");

//     const [club_id, post_id] = decoded.split(":");

//     if (!club_id || !post_id) {
//       return res.status(400).json({ success: false, message: "Invalid link" });
//     }

//     const post = await Posts.findOne({
//       id: parseInt(post_id),
//       club_id: parseInt(club_id),
//     });

//     if (!post) {
//       return res.status(404).json({ success: false, message: "Post not found" });
//     }

//     res.json({ success: true, data: post });

//   } catch (err) {
//     console.error(err);
//     res.status(500).json({ success: false });
//   }
// };
const getTimeAgo = (date) => {
  const now = new Date();
  const seconds = Math.floor((now - new Date(date)) / 1000);
  if (seconds < 1) return `Just Now`;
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

    // 🔹 check club
    const club = await Club.findOne({ id: club_id, status: 0 });

    if (!club) {
      return res.status(404).json({
        success: false,
        message: "Club not found",
      });
    }

    // 🔹 check membership
    const membership = await ClubMembers.findOne({
      user_id,
      club_id,
      status: 0,
      blocked_status: 0,
    });

    let posts;

    if (membership) {
      const skip = (page - 1) * limit;
      let data = {
        club_id,
        status: 0,
      };
      if (type && ["requirement", "update"].includes(type)) {
        data.type = type;
      }
      if (last_record_id) {
        data.id = { $lt: last_record_id }; // Changed to $gt as per your requirement
      }
      posts = await Posts.find({ ...data })
        .sort({ created_at: -1 })
        // .skip(skip)
        .limit(parseInt(limit))
        .lean();
    } else {
      posts = await Posts.find({ club_id, status: 0 })
        .sort({ created_at: -1 })
        .limit(4)
        .lean();
    }
    const userIds = [...new Set(posts.map((p) => p.user_id))];
    const postIds = [...new Set(posts.map((p) => p.id))];
    const requirementPostIds = [
      ...new Set(
        posts.filter((p) => p.type === "requirement").map((p) => p.id),
      ),
    ];
    if (userIds.length > 0) {
      const [users] = await mainDbPool.query(
        `SELECT id, first_name AS full_name, profile, designation ,company_name
         FROM endusers 
         WHERE id IN (?)`,
        [userIds],
      );

      userMap = users.reduce((acc, user) => {
        acc[user.id] = user;
        return acc;
      }, {});
    }

    const LikedPosts = await PostLikes.find(
      { post_id: { $in: postIds }, user_id: user_id },
      { _id: 1, post_id: 1 },
    );
    const Responded = await RequirementResponses.find(
      { post_id: { $in: requirementPostIds }, user_id: user_id },
      { _id: 1, post_id: 1 },
    );
    const BASE_URL = process.env.SHARE_BASE_URL;
        const FOURTEEN_DAYS = 14 * 24 * 60 * 60 * 1000;      
        const now = Date.now();

    const finalPosts = posts.map((post) => {
const createdTime = new Date(post.created_at).getTime();

  let is_expired = 1;
  let days_left = 0;

  if (createdTime && !isNaN(createdTime)) {
    const expiryTime = createdTime + FOURTEEN_DAYS;
    const diff = expiryTime - now;

    if (diff > 0) {
      is_expired = 0;
      days_left = Math.ceil(diff / (1000 * 60 * 60 * 24));
    } else {
      is_expired = 1;
      days_left = 0;
    }
  }
  return {
      ...post,
      is_expired,
      days_left: days_left,
      share_link :post.share_link?BASE_URL+ post.share_link:null,
      type: post.type == "requirement" ? "Requirement" : "Update",
      posted_by: userMap[post.user_id] || null,
      time_ago: getTimeAgo(post.created_at),
      isLiked: LikedPosts.find((p) => p.post_id === post.id) ? true : false,
      isResponded: Responded.find((p) => p.post_id === post.id) ? true : false,
  }});

    return res.json({
      success: true,
      is_member: !!membership,
      club,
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
const deletePost = async (req, res) => {
  try {
    const user_id = req.user.id;
    const { post_id } = req.body;

    if (!post_id) {
      return res.status(400).json({
        success: false,
        message: "post_id is required",
      });
    }

    const post = await Posts.findOne({ id: post_id });

    if (!post) {
      return res.status(404).json({
        success: false,
        message: "Post not found",
      });
    }

    if (post.user_id !== user_id) {
      return res.status(403).json({
        success: false,
        message: "Unauthorized",
      });
    }

    const FOURTEEN_DAYS = 14 * 24 * 60 * 60 * 1000;
    const isWithin14Days =
      new Date() - new Date(post.created_at) <= FOURTEEN_DAYS;

    // =========================
    // 🔴 REQUIREMENT DELETE RULE
    // =========================
    if (post.type === "requirement" && !isWithin14Days) {
      return res.status(400).json({
        success: false,
        message: "Requirement post can only be deleted within 14 days",
      });
    }

    const today = new Date();
    const createdAt = new Date(post.created_at);

    const isToday =
      createdAt.getDate() === today.getDate() &&
      createdAt.getMonth() === today.getMonth() &&
      createdAt.getFullYear() === today.getFullYear();

    // 🔥 build update
    const incFields = {
      total_posts: -1,
    };

    if (isToday) {
      incFields.today_posts = -1;
    }

    // 🔥 run in parallel (better performance)
    await Promise.all([
      Posts.updateOne({ id: post_id }, { $set: { status: 1 } }),

      Club.updateOne(
        { id: post.club_id },
        {
          $inc: incFields,
        }
      ),
      UserDetails.updateOne(
        { user_id: user_id },
        {
          $inc: {posts_count:-1},
        }
      ),
    ]);
    return res.json({
      success: true,
      message: "Post deleted successfully",
    });
  } catch (error) {
    console.error("Delete post error:", error);
    return res.status(500).json({
      success: false,
      message: "Internal server error",
    });
  }
};
const togglePostStatus = async (req, res) => {
  try {
    const user_id = req.user.id;
    const { post_id, active } = req.body;

    if (!post_id || active === undefined) {
      return res.status(400).json({
        success: false,
        message: "post_id and active are required",
      });
    }

    const post = await Posts.findOne({ id: post_id });

    if (!post) {
      return res.status(404).json({
        success: false,
        message: "Post not found",
      });
    }

    if (post.user_id !== user_id) {
      return res.status(403).json({
        success: false,
        message: "Unauthorized",
      });
    }

    const FOURTEEN_DAYS = 14 * 24 * 60 * 60 * 1000;
    const isWithin14Days =
      new Date() - new Date(post.created_at) <= FOURTEEN_DAYS;
    if (post.type === "requirement") {
      if (!isWithin14Days) {
        return res.status(400).json({
          success: false,
          message: "Can only deactivate within 14 days",
        });
      }

      post.active = active;
    } else {
      post.active = active;
    }

    await post.save();

    return res.json({
      success: true,
      message: "Post status updated successfully",
      data: {
        post_id: post.id,
        active: post.active,
      },
    });
  } catch (error) {
    console.error("Toggle status error:", error);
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
    const fourteenDaysAgo = new Date(Date.now() - 14 * 24 * 60 * 60 * 1000);

    // 🔹 2. Validate post
    const post = await Posts.findOne({
      id: post_id,
      status: 0,
      active: 0,
      created_at: { $gte: fourteenDaysAgo },
    });
    console.log(post);
    if (!post || post.type !== "requirement") {
      return res.status(400).json({
        success: false,
        message: "Requirement post not found or inactive",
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
      message: "Interest submitted",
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
// const handleShareRedirect = async (req, res) => {
//   try {
//     const encoded = req.params.encoded;

//     // Decode only post_id (example: "MzU5NzI=" → "35972")
//     const decoded = Buffer.from(encoded, "base64").toString("utf-8").trim();

//     let id = decoded;
//     if (isNaN(id)) {
//       const [type, idd] = decoded.split("-");
//       id = parseInt(idd);
//     }
//     if (!id || isNaN(id)) {
//       return res.status(400).send("Invalid shared link");
//     }

//     // Default values
//     const DEFAULT_IMAGE =
//       "https://deccanfounders.com/wp-content/uploads/2025/11/Deccan-Founders-.jpg";
//     const DEFAULT_TITLE = "Deccan Founders";

//     let thumbnail = DEFAULT_IMAGE;
//     let postTitle = DEFAULT_TITLE;

  

//     // --------------------------
//     // APP REDIRECT URLS
//     // --------------------------
//     const appUrl = `deccanfounders://${id}`;
//     const fallbackUrlAndroid =
//       "https://play.google.com/store/apps/details?id=com.deccanfounders.app";
//     const fallbackUrliOS =
//       "https://apps.apple.com/in/app/deccan-founders/id6755296614";

//     // --------------------------
//     // SEND HTML WITH META TAGS
//     // --------------------------
//     const html = `
// <!DOCTYPE html>
// <html>
// <head>
// <title>${postTitle}</title>
// <meta name="viewport" content="width=device-width, initial-scale=1">

// <script>
//   function openApp() {
//     const appUrl = "${appUrl}";
//     const androidUrl = "${fallbackUrlAndroid}";
//     const iosUrl = "${fallbackUrliOS}";
//     const ua = navigator.userAgent;
//     const isAndroid = /Android/i.test(ua);
//     const isiOS = /iPhone|iPad|iPod/i.test(ua);

//     const start = Date.now();

//     // Attempt to open the app
//     window.location = appUrl;

//     setTimeout(() => {
//       const elapsed = Date.now() - start;

//       // If elapsed time is very small → app did NOT open (Safari stays active)
//       if (elapsed < 700) {
//         if (isiOS) {
//           window.location = iosUrl;
//         } else if (isAndroid) {
//           window.location = androidUrl;
//         } else {
//           window.location = "https://deccanfounders.com";
//         }
//       }

//       // If elapsed > 700ms → iOS paused timeout, app opened → DO NOTHING
//     }, 650); // Works best on all iPhones
//   }

//   window.onload = openApp;
// </script>


// </head>
// <body>
// <p>Redirecting to app...</p>
// </body>
// </html>
// `;

//     res.set("Content-Type", "text/html");
//     res.send(html);
//   } catch (error) {
//     console.error("Redirect error:", error);
//     res.status(500).send("Something went wrong");
//   }
// };

const handleShareRedirect = async (req, res) => {
  try {
    const encoded = req.params.encoded;

    // Decode base64
    const decoded = Buffer.from(encoded, "base64")
      .toString("utf-8")
      .trim();

    console.log("Decoded Share:", decoded);

    const DEFAULT_IMAGE ="https://deccanfounders.com/wp-content/uploads/2025/11/Deccan-Founders-.jpg";

    const DEFAULT_TITLE = "Deccan Founders";

    const DEFAULT_DESCRIPTION =
      "Check out this on Deccan Founders!";

    let thumbnail = DEFAULT_IMAGE;
    let postTitle = DEFAULT_TITLE;
    let postDescription = DEFAULT_DESCRIPTION;

    let appUrl = "deccanfounders://home";

    // ---------------------------------------------------
    // CLUB SHARE
    // Format: Club-4
    // ---------------------------------------------------
    if (decoded.startsWith("Club-")) {
      const [, clubId] = decoded.split("-");

      if (!clubId || isNaN(clubId)) {
        return res.status(400).send("Invalid club link");
      }

      const clubData = await Club.findOne({
        id: Number(clubId),
        status: 0,
      }).lean();

      if (!clubData) {
        return res.status(404).send("Club not found");
      }

      postTitle = clubData.name || DEFAULT_TITLE;
      
      postDescription =
        "Join this club on Deccan Founders";
        if(clubData.share_image){ thumbnail=process.env.IMAGE_BASE_URL + clubData.share_image}
      // priority:
      // profile_images[0] -> icon -> default
      // if(clubData.name=="Hyderabad"){thumbnail=process.env.IMAGE_BASE_URL + "clubs/share-images/Hyderabad.jpg"}
      // // if(clubData.name=="Hyderabad"){}
      // if(clubData.name=="Bengaluru"){thumbnail=process.env.IMAGE_BASE_URL + "clubs/share-images/Bangalore.jpg";}
      // if(clubData.name=="Delhi"){thumbnail=process.env.IMAGE_BASE_URL + "clubs/share-images/Delhi.jpg"}
      // if (
      //   clubData.profile_images &&
      //   clubData.profile_images.length > 0
      // ) {
      //   thumbnail =
      //     process.env.IMAGE_BASE_URL +
      //     clubData.profile_images[0];
      // } else if (clubData.icon) {
      //   thumbnail =
      //     process.env.IMAGE_BASE_URL +
      //     clubData.icon;
      // }

      appUrl = `deccanfounders://club/${clubId}`;
    }

    // ---------------------------------------------------
    // CLUB POST SHARE
    // Format: ClubPosts-1-27
    // ClubPosts-club_id-post_id
    // ---------------------------------------------------
    else if (decoded.startsWith("ClubPosts-")) {
      const [, clubId, postId] = decoded.split("-");

      if (
        !clubId ||
        !postId ||
        isNaN(clubId) ||
        isNaN(postId)
      ) {
        return res.status(400).send("Invalid club post link");
      }

      const postData = await Posts.findOne({
        id: Number(postId),
        club_id: Number(clubId),
        status: 0,
      }).lean();

      if (!postData) {
        return res.status(404).send("Post not found");
      }

      const clubData = await Club.findOne({
        id: Number(clubId),
      }).lean();

      // ---------------------------------
      // META TITLE
      // ---------------------------------
      postTitle =
        postData.title ||
        clubData?.name ||
        DEFAULT_TITLE;

      // ---------------------------------
      // META DESCRIPTION
      // ---------------------------------
      postDescription =
        postData.description ||
        "Check out this club post on Deccan Founders";

      // ---------------------------------
      // IMAGE PRIORITY
      // update post image -> club image -> icon -> default
      // ---------------------------------

      if (
        postData.type === "update" &&
        postData.images &&
        postData.images.length > 0
      ) {
        thumbnail =
          process.env.IMAGE_BASE_URL +
          postData.images[0];
      }
      // else if(clubData.name=="Hyderabad"){thumbnail=process.env.IMAGE_BASE_URL + "clubs/share-images/Hyderabad.jpg"}
      // else if(clubData.name=="Bengaluru"){thumbnail=process.env.IMAGE_BASE_URL + "clubs/share-images/Bangalore.jpg";}
      // else if(clubData.name=="Delhi"){thumbnail=process.env.IMAGE_BASE_URL + "clubs/share-images/Delhi.jpg"}
       else if(clubData.share_image){ thumbnail=process.env.IMAGE_BASE_URL + clubData.share_image}
      appUrl = `deccanfounders://club-post/${clubId}/${postId}`;
    }

    // ---------------------------------------------------
    // NORMAL POST SHARE (OLD FLOW)
    // ---------------------------------------------------
    else {
      let id = decoded;

      if (isNaN(id)) {
        const [type, idd] = decoded.split("-");
        id = parseInt(idd);
      }

      if (!id || isNaN(id)) {
        return res.status(400).send("Invalid shared link");
      }

      appUrl = `deccanfounders://${id}`;
    }
    
    // ---------------------------------------------------
    // FALLBACK URLS
    // ---------------------------------------------------
    const fallbackUrlAndroid =
      "https://play.google.com/store/apps/details?id=com.deccanfounders.app";

    const fallbackUrliOS =
      "https://apps.apple.com/in/app/deccan-founders/id6755296614";

    const currentUrl = `${req.protocol}://${req.get(
      "host"
    )}${req.originalUrl}`;

    // ---------------------------------------------------
    // HTML RESPONSE
    // ---------------------------------------------------
    console.log(postTitle,"postDescription",postDescription,"thumbnail",thumbnail)
    const html = `
<!DOCTYPE html>
<html>
<head>

<title>${postTitle}</title>

<meta name="viewport" content="width=device-width, initial-scale=1">

<!-- Open Graph -->
<meta property="og:title" content="${postTitle}">
<meta property="og:description" content="${postDescription}">
<meta property="og:image" content="${thumbnail}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:type" content="image/png">
<meta property="og:type" content="article">
<meta property="og:url" content="${currentUrl}">

<!-- Twitter -->
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${postTitle}">
<meta name="twitter:description" content="${postDescription}">
<meta name="twitter:image" content="${thumbnail}">

<script>
  function openApp() {

    const appUrl = "${appUrl}";
    const androidUrl = "${fallbackUrlAndroid}";
    const iosUrl = "${fallbackUrliOS}";

    const ua = navigator.userAgent;

    const isAndroid = /Android/i.test(ua);
    const isiOS = /iPhone|iPad|iPod/i.test(ua);

    const start = Date.now();

    // Attempt app open
    window.location = appUrl;

    setTimeout(() => {

      const elapsed = Date.now() - start;

      // app not opened
      if (elapsed < 700) {

        if (isiOS) {
          window.location = iosUrl;
        }
        else if (isAndroid) {
          window.location = androidUrl;
        }
        else {
          window.location = "https://deccanfounders.com";
        }
      }

    }, 650);
  }

  window.onload = openApp;
</script>

</head>

<body>
  <p>Redirecting to app...</p>
</body>

</html>
`;

    res.set("Content-Type", "text/html");

    return res.send(html);

  } catch (error) {

    console.error("Redirect error:", error);

    return res.status(500).send("Something went wrong");
  }
};

module.exports = {
  saveClub,
  getClubs,
  deleteClubImage,
  joinClub,
  leaveClub,
  savePost,
  // getpost,
  markInterest,
  getClubPosts,
  toggleLike,
  getRequirementResponses,
  addView,
  getTimeAgo,
  deletePost,
  togglePostStatus,
  handleShareRedirect
};
