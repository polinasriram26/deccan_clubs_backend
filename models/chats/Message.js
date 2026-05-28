const mongoose = require("mongoose");

const messageSchema = new mongoose.Schema({
  chatId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "Chat",
  },
  senderId: {
    type: Number, // MySQL user ID
    required: true
  },
  encryptedMessage: String,
  iv: String,
  tag: String,
}, { timestamps: true });

module.exports = mongoose.model("Message", messageSchema);