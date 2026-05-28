const mongoose = require("mongoose");

const chatKeySchema = new mongoose.Schema({
  chatId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "Chat",
  },
  userId: {
    type: Number, // MySQL user ID
    required: true
  },
  encryptedKey: String,
}, { timestamps: true });

module.exports = mongoose.model("ChatKey", chatKeySchema);