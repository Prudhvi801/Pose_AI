const mongoose = require('mongoose');

const userSchema = new mongoose.Schema({
  username: {
    type: String,
    required: true,
    unique: true,
    trim: true,
    minlength: 3,
    maxlength: 40,
  },
  passwordHash: { type: String, required: true, select: false },
  legacySqliteId: { type: Number, default: null },
}, { timestamps: true });

module.exports = mongoose.model('User', userSchema);
