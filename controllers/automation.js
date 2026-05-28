const cron = require("node-cron");
const moment = require("moment-timezone");
const Club = require("../models/clubs_mongo");
const Posts = require("../models/posts");

const IST = "Asia/Kolkata";

// runs at 12:00 AM IST daily
cron.schedule(
  "0 0 * * *",
  async () => {
    console.log("🕛 Running daily today_posts reset (IST)");

    try {
      // =======================================
      // 🔹 1. GET IST TIME RANGE
      // =======================================
      const startOfDay = moment().tz(IST).startOf("day").toDate();
      const endOfDay = moment().tz(IST).endOf("day").toDate();

      console.log("IST Range:", startOfDay, "→", endOfDay);

      // =======================================
      // 🔹 2. AGGREGATE POSTS PER CLUB
      // =======================================
      const counts = await Posts.aggregate([
        {
          $match: {
            created_at: {
              $gte: startOfDay,
              $lte: endOfDay,
            },
          },
        },
        {
          $group: {
            _id: "$club_id",
            count: { $sum: 1 },
          },
        },
      ]);

      // =======================================
      // 🔹 3. RESET ALL CLUB COUNTS
      // =======================================
      await Club.updateMany({}, { $set: { today_posts: 0 } });

      // =======================================
      // 🔹 4. BULK UPDATE COUNTS
      // =======================================
      if (counts.length) {
        const bulkOps = counts.map((c) => ({
          updateOne: {
            filter: { id: c._id },
            update: { $set: { today_posts: c.count } },
          },
        }));

        await Club.bulkWrite(bulkOps);
      }

      console.log("✅ today_posts updated successfully");
    } catch (err) {
      console.error("❌ Cron error:", err);
    }
  },
  {
    timezone: IST, // 🔥 CRITICAL
  }
);