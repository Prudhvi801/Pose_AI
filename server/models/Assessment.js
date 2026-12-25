const mongoose = require('mongoose');

const assessmentSchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  testType: { type: String, required: true, enum: ['squats', 'pushups', 'jumps', 'hexagon'] },
  result: { type: String, required: true },
  videoId: { type: String, default: null },
}, { timestamps: true });

module.exports = mongoose.model('Assessment', assessmentSchema);
