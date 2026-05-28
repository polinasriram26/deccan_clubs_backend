const jwt = require('jsonwebtoken');
const {mainDbPool} = require('../db'); 
require('dotenv').config();


const authMiddleware = async (req, res, next) => {
  let token = req.header('Authorization')?.split(' ')[1] || req.body?.token;

  if (!token) {
    return res.status(401).json({ success: false, message: 'Authorization token missing.' });
  }

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    const userId = decoded.user_id;

    const [results] = await mainDbPool.query(
      `SELECT * FROM auth WHERE user_id = ? AND auth_token = ? AND status = 0`,
      [userId, token]
    );

    if (results.length === 0) {
      return res.status(401).json({ success: false, message: 'Token not registered or has been removed.' });
    }

    // ✅ Fetch user role and attach to request
    const [[user]] = await mainDbPool.query(`SELECT id, role_id FROM users WHERE id = ?`, [userId]);

    if (!user) {
      return res.status(401).json({ success: false, message: 'User not found.' });
    }

    req.user = {
      id: user.id,
      role_id: user.role_id
    };

    console.log(`✅ Authenticated User: ID=${user.id}, Role_ID=${user.role_id}`);

    next();
  } catch (err) {
    console.error("❌ Auth Error:", err);
    return res.status(401).json({ success: false, message: 'Token is invalid or expired.' });
  }
};

const checkModulePermission = (moduleName) => {
  return async (req, res, next) => {
    try {
      const roleId = req.user?.role_id;

      if (!roleId) {
        return res.status(401).json({ message: "Invalid role" });
      }

      const [rows] = await mainDbPool.query(
        `SELECT module_id FROM role_module_permissions WHERE role_id = ?`,
        [roleId]
      );

      if (!rows.length) {
        return res.status(403).json({ message: "No modules assigned to this role" });
      }

      let allowedModules = [];

      try {
        allowedModules = JSON.parse(rows[0].module_id);
      } catch (e) {
        return res.status(500).json({ message: "Invalid module format in DB" });
      }

      console.log(`🔍 Role ${roleId} has access to modules:`, allowedModules);

      if (!allowedModules.includes(moduleName)) {
        console.log(`❌ Access Denied: Role ${roleId} tried to access '${moduleName}'`);
        return res.status(403).json({ message: `Access denied to module: ${moduleName}` });
      }

      console.log(`✅ Access Granted to module: '${moduleName}' for role: ${roleId}`);
      next();
    } catch (err) {
      console.error("❌ Module permission check error:", err);
      res.status(500).json({ message: "Internal server error" });
    }
  };
};

const endUsersauthMiddleware = async (req, res, next) => {
  let token = req.header('Authorization')?.split(' ')[1] || req.body.token;

  if (!token) {
    return res.status(401).json({ success: false, message: 'Authorization token missing.' });
  }

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    const userId = decoded.user_id;
    console.log(userId);

    const [results] = await mainDbPool.query(
      `SELECT * FROM endusersauth WHERE user_id = ? AND auth_token = ? AND status = 0`,
      [userId, token]
    );

    if (results.length === 0) {
      return res.status(401).json({ success: false, message: 'Token not registered or has been removed.' });
    }

    // ✅ Fetch user role and attach to request
    const [[user]] = await mainDbPool.query(`SELECT id FROM endusers WHERE id = ?`, [userId]);

    if (!user) {
      return res.status(401).json({ success: false, message: 'User not found.' });
    }

    req.user = {
      id: user.id,
    };

    console.log(`✅ Authenticated User: ID=${user.id}`);

    next();
  } catch (err) {
    console.error("❌ Auth Error:", err);
    return res.status(401).json({ success: false, message: 'Token is invalid or expired.' });
  }
};
const checkEndUserToken = async (token) => {
  if (!token) return null;  // No token, skip auth

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    const userId = decoded.user_id;

    const [results] = await mainDbPool.query(
      `SELECT * FROM endusersauth WHERE user_id = ? AND auth_token = ? AND status = 0`,
      [userId, token]
    );

    if (!results.length) return null;

    const [[user]] = await mainDbPool.query(`SELECT id FROM endusers WHERE id = ?`, [userId]);
    return user || null;
  } catch (err) {
    console.error("❌ Auth Error:", err);
    return null;
  }
};

module.exports = { authMiddleware, checkModulePermission,endUsersauthMiddleware,checkEndUserToken };
