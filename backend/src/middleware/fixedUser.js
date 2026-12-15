const { TEMP_USER_ID } = require("../config/tempUser");

// TEMPORARY: every request uses the same user id
module.exports = (req, res, next) => {
  req.user = {
    id: TEMP_USER_ID,       // walletController eka use karanne me eka
    userId: TEMP_USER_ID,   // authController / JWT style (passe use karanna puluwan)
  };
  next();
};