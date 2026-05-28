const express = require('express');
const router = express.Router();
const upload = require('../middleware/multer')

const {saveClub,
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
       togglePostStatus,
       deletePost
} = require('../controllers/clubscontroller');
// } = require('../controllers/clubscontroller_copy');


const { authMiddleware,endUsersauthMiddleware } = require('../middleware/authMiddleware');


//Clubs
router.post("/club",upload.fields([
    { name: "images", maxCount: 5 },
    { name: "icon", maxCount: 1 },
    { name: "share_image", maxCount: 1 },
  ]),saveClub);
router.get("/club/get",endUsersauthMiddleware, getClubs);
router.delete("/club/image", deleteClubImage);
router.post("/club/join", endUsersauthMiddleware,joinClub);
router.post("/club/leave", endUsersauthMiddleware,leaveClub);


//Posts
router.post("/post/save",endUsersauthMiddleware,upload.array("images", 5),savePost);
// router.post("/post/:",endUsersauthMiddleware,savePost);https://chatgpt.com/c/69d64407-4c74-83a8-ba95-cd1a1d911709
router.post("/club/getposts",endUsersauthMiddleware,getClubPosts);
router.post("/club/post/delete",endUsersauthMiddleware,deletePost);
router.post("/club/post/toggle",endUsersauthMiddleware,togglePostStatus);
router.post("/post/markintrest",endUsersauthMiddleware,markInterest);
router.post("/post/gerresponses",endUsersauthMiddleware,getRequirementResponses);
router.post("/post/like",endUsersauthMiddleware,toggleLike);
router.post("/post/view",endUsersauthMiddleware,addView);
module.exports = router;


// so consitons are,

// user already joined the club ,the post type must be requirement,the post must not exceeded 7 days from created time,if already shown intrest then leave it with a success message