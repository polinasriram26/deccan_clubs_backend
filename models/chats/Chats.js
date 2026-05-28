const mongoose = require("mongoose");

const chatSchema = new mongoose.Schema({
  members: [{
    type: Number, // MySQL user ID
    required: true
  }]
}, { timestamps: true });

module.exports = mongoose.model("Chat", chatSchema);