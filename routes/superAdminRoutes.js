const express = require('express');
const router = express.Router();
const {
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
} = require('../controllers/superAdminController');
const { authMiddleware,endUsersauthMiddleware } = require('../middleware/authMiddleware');
//User_category
router.post('/jobrole/save',authMiddleware, saveJobRole);
router.post('/jobrole/delete',authMiddleware, deleteJobRole);
router.post('/jobrole/get', getJobRoles);
router.post('/services/save',authMiddleware, saveServices);
router.post('/services/delete',authMiddleware, deleteServices);
router.post('/services/get', getServices);
router.post('/designations/save',authMiddleware, saveDesignations);
router.post('/designations/delete',authMiddleware, deleteDesignation);
router.post('/designations/get', getDesignations);

//clubs
router.get("/club/get",authMiddleware, getClubs);
router.post("/club/getposts",authMiddleware,getClubPosts);
router.post("/post/gerresponses",authMiddleware,getRequirementResponses);

//Notifications
router.post("/club/sendnotications", triggerEngagementNotifications);
module.exports = router;
