const express = require('express');
const router = express.Router();
const {
  handleShareRedirect
} = require('../controllers/clubscontroller');

//User_category
router.get('/share/:encoded', handleShareRedirect);


module.exports = router;
