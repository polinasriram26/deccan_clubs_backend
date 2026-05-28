const Chat = require("../models/chats/Chat");
const ChatKey = require("../models/chats/ChatKey");
const { generateAESKey, encryptAESKey } = require("../utils/crypto");
const { mainDbPool } = require("../config/db");

exports.createChat = async (req, res) => {
  try {
    const senderId = req.user.id;
    const { receiverId } = req.body;

    // ✅ 1. Get users from MySQL
    const [users] = await mainDbPool.execute(
      "SELECT id, public_key FROM users WHERE id IN (?, ?)",
      [senderId, receiverId]
    );

    if (users.length !== 2) {
      return res.status(404).json({ message: "User not found" });
    }

    const sender = users.find(u => u.id === senderId);
    const receiver = users.find(u => u.id === receiverId);

    // ✅ 2. Create chat
    const chat = await Chat.create({
      members: [senderId, receiverId],
    });

    // ✅ 3. Generate AES key
    const aesKey = generateAESKey();

    // ✅ 4. Encrypt AES key for both users
    const encryptedKeySender = encryptAESKey(aesKey, sender.public_key);
    const encryptedKeyReceiver = encryptAESKey(aesKey, receiver.public_key);

    // ✅ 5. Store in Mongo
    await ChatKey.insertMany([
      {
        chatId: chat._id,
        userId: senderId,
        encryptedKey: encryptedKeySender,
      },
      {
        chatId: chat._id,
        userId: receiverId,
        encryptedKey: encryptedKeyReceiver,
      },
    ]);

    res.json({ success: true, chat });

  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
};