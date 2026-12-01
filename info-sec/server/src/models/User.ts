// server/src/models/User.ts
import { Schema, model } from "mongoose";

/**
 * What the server knows about a user. Note what is ABSENT: no password, no
 * encryption key, no search key. `salt` is public by design (needed by the
 * browser to re-derive keys); `authHash` is a scrypt hash of the
 * client-derived authKey.
 */
const userSchema = new Schema(
  {
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },
    name: { type: String, trim: true, default: "" }, // plaintext display name
    salt: { type: String, required: true }, // base64, 16 bytes
    authHash: { type: String, required: true }, // scrypt$v1$...
  },
  { timestamps: true },
);

export const User = model("User", userSchema);