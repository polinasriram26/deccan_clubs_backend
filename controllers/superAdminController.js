const {mainDbPool} = require('../db');
const Club = require("../models/clubs_mongo");
const ClubMembers = require("../models/club_members");
const Posts = require("../models/posts");
const RequirementResponses = require("../models/requirement_response");
const PostLikes = require("../models/postLikes");
const PostViews = require("../models/postViews");
const UserDetails = require("../models/user_details");
const {getTimeAgo} = require("./clubscontroller");
const { getProducer } = require("../config/kafka");

//JobRoles
const saveJobRole = async (req, res) => {
  try {
    const { id, title } = req.body;
    let status = req.body?.status;
    if (!title) {
      return res.status(400).json({
        success: false,
        message: "Title is required",
      });
    }

    if (id) {
      // UPDATE
      const [get] = await mainDbPool.execute(`SELECT * FROM job_roles WHERE id=?`,[id]);
      if(get.length===0) return res.status(400).json({message:"job role not found"})
      if(!status && status!==0) status=get[0].status;
      const [result] = await mainDbPool.execute(
        `UPDATE job_roles 
         SET title = ?, status = ? 
         WHERE id = ?`,
        [title, status, id]
      );

      return res.json({
        success: true,
        message: "Job role updated successfully",
      });
    } else {
      // INSERT
      const [result] = await mainDbPool.execute(
        `INSERT INTO job_roles (title, status) VALUES (?, ?)`,
        [title, status ?? 0]
      );

      return res.json({
        success: true,
        message: "Job role created successfully",
        insertId: result.insertId,
      });
    }
  } catch (error) {
    console.error(error);
    return res.status(500).json({
      success: false,
      message: "Server error",
    });
  }
};

const deleteJobRole = async (req, res) => {
  try {
    const id  = req.body?.id;
     if (!id) {
      return res.status(400).json({
        success: false,
        message: "id is required",
      });
    }
    const [result] = await mainDbPool.execute(
      `DELETE FROM job_roles WHERE id = ?`,
      [id]
    );

    if (result.affectedRows === 0) {
      return res.status(200).json({
        success: false,
        message: "Job role not found",
      });
    }

    return res.json({
      success: true,
      message: "Job role deleted successfully",
    });
  } catch (error) {
    console.error(error);
    return res.status(500).json({
      success: false,
      message: "Server error",
    });
  }
};

const getJobRoles = async (req, res) => {
  try {
    const id  = req.body?.id;

    let query = `SELECT * FROM job_roles`;
    let params = [];

    if (id) {
      query += ` WHERE id = ?`;
      params.push(id);
    }

    const [rows] = await mainDbPool.execute(query, params);

    return res.json({
      success: true,
      data: rows,
    });
  } catch (error) {
    console.error(error);
    return res.status(500).json({
      success: false,
      message: "Server error",
    });
  }
};

//Services
const saveServices = async (req, res) => {
  try {
    const { id, title } = req.body;
    let status = req.body?.status;
    if (!title) {
      return res.status(400).json({
        success: false,
        message: "Title is required",
      });
    }

    if (id) {
      // UPDATE
      const [get] = await mainDbPool.execute(`SELECT * FROM services WHERE id=?`,[id]);
      if(get.length===0) return res.status(400).json({message:"job role not found"})
      if(!status && status!==0) status=get[0].status;
      const [result] = await mainDbPool.execute(
        `UPDATE services 
         SET title = ?, status = ? 
         WHERE id = ?`,
        [title, status, id]
      );

      return res.json({
        success: true,
        message: "Services updated successfully",
      });
    } else {
      // INSERT
      const [result] = await mainDbPool.execute(
        `INSERT INTO services (title, status) VALUES (?, ?)`,
        [title, status ?? 0]
      );

      return res.json({
        success: true,
        message: "Service created successfully",
        insertId: result.insertId,
      });
    }
  } catch (error) {
    console.error(error);
    return res.status(500).json({
      success: false,
      message: "Server error",
    });
  }
};

const deleteServices = async (req, res) => {
  try {
    const id  = req.body?.id;
     if (!id) {
      return res.status(400).json({
        success: false,
        message: "id is required",
      });
    }
    const [result] = await mainDbPool.execute(
      `DELETE FROM services WHERE id = ?`,
      [id]
    );

    if (result.affectedRows === 0) {
      return res.status(200).json({
        success: false,
        message: "Service not found",
      });
    }

    return res.json({
      success: true,
      message: "Service deleted successfully",
    });
  } catch (error) {
    console.error(error);
    return res.status(500).json({
      success: false,
      message: "Server error",
    });
  }
};

const getServices = async (req, res) => {
  try {
    const id  = req.body?.id;

    let query = `SELECT * FROM services`;
    let params = [];

    if (id) {
      query += ` WHERE id = ?`;
      params.push(id);
    }

    const [rows] = await mainDbPool.execute(query, params);

    return res.json({
      success: true,
      data: rows,
    });
  } catch (error) {
    console.error(error);
    return res.status(500).json({
      success: false,
      message: "Server error",
    });
  }
};

//Designations

const saveDesignations = async (req, res) => {
  try {
    const { id, title } = req.body;
    let status = req.body?.status;
    if (!title) {
      return res.status(400).json({
        success: false,
        message: "Title is required",
      });
    }

    if (id) {
      // UPDATE
      const [get] = await mainDbPool.execute(`SELECT * FROM designations WHERE id=?`,[id]);
      if(get.length===0) return res.status(400).json({message:"job role not found"})
      if(!status && status!==0) status=get[0].status;
      const [result] = await mainDbPool.execute(
        `UPDATE services 
         SET title = ?, status = ? 
         WHERE id = ?`,
        [title, status, id]
      );

      return res.json({
        success: true,
        message: "Designation updated successfully",
      });
    } else {
      // INSERT
      const [result] = await mainDbPool.execute(
        `INSERT INTO designations (title, status) VALUES (?, ?)`,
        [title, status ?? 0]
      );

      return res.json({
        success: true,
        message: "designation created successfully",
        insertId: result.insertId,
      });
    }
  } catch (error) {
    console.error(error);
    return res.status(500).json({
      success: false,
      message: "Server error",
    });
  }
};

const deleteDesignation = async (req, res) => {
  try {
    const id  = req.body?.id;
     if (!id) {
      return res.status(400).json({
        success: false,
        message: "id is required",
      });
    }
    const [result] = await mainDbPool.execute(
      `DELETE FROM designations WHERE id = ?`,
      [id]
    );

    if (result.affectedRows === 0) {
      return res.status(200).json({
        success: false,
        message: "designations not found",
      });
    }

    return res.json({
      success: true,
      message: "designation deleted successfully",
    });
  } catch (error) {
    console.error(error);
    return res.status(500).json({
      success: false,
      message: "Server error",
    });
  }
};

const getDesignations = async (req, res) => {
  try {
    const id  = req.body?.id;

    let query = `SELECT * FROM designations`;
    let params = [];

    if (id) {
      query += ` WHERE id = ?`;
      params.push(id);
    }

    const [rows] = await mainDbPool.execute(query, params);

    return res.json({
      success: true,
      data: rows,
    });
  } catch (error) {
    console.error(error);
    return res.status(500).json({
      success: false,
      message: "Server error",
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
        return res.status(200).json({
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
  
    if (id) {
      clubs = {
        ...clubs.toObject(),
      };
    } else {
      clubs = clubs.map((club) => ({
        ...(club.toObject?.() || club),
      }));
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



    let posts;

  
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

    const finalPosts = posts.map((post) => ({
      ...post,
      posted_by: userMap[post.user_id] || null,
      time_ago: getTimeAgo(post.created_at),
    }));

    return res.json({
      success: true,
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
const triggerEngagementNotifications = async (req, res) => {
  try {
    const { title, body } = req.body;

    if (!title || !body) {
      return res.status(400).json({
        success: false,
        message: "title and body are required",
      });
    }
    const producer =await getProducer();
    await producer.send({
      topic: "notifications",
      messages: [
        {
          value: JSON.stringify({
            type: "engagement_trigger",
            title,
            body,
            triggered_at: new Date(),
          }),
        },
      ],
    });

    return res.json({
      success: true,
      message: "Engagement job queued to Kafka",
    });

  } catch (err) {
    console.error("❌ Controller Error:", err);
    return res.status(500).json({
      success: false,
      message: "Failed to trigger engagement notifications",
    });
  }
};
module.exports = {
                saveJobRole,
                deleteJobRole,
                getJobRoles,
                saveServices,
                deleteServices,
                getServices,
                saveDesignations,
                deleteDesignation,
                getDesignations,
                getClubs,
                getClubPosts,
                getRequirementResponses,
                triggerEngagementNotifications
}