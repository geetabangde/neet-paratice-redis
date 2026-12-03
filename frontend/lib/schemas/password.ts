import { z } from "zod";
import { emailField, mobileField, otpField } from "./fields";

// The rules for the password forms (login with a password, set / reset with an OTP, change, and the profile details).
// The server checks everything again (and refuses common passwords, or one that holds the email's name).

// Login: only "something was typed" (a wrong one is the server's answer)
export const passwordField = z.string().min(1, "Enter your password.").max(72, "The password is too long.");

// A new password: 8 to 72 characters, with a letter and a number. bcrypt reads the first 72 bytes only, so the length is counted in bytes.
export const newPasswordField = z
  .string()
  .min(1, "Enter a new password.")
  .refine((value) => {
    const bytes = new TextEncoder().encode(value).length;
    return bytes >= 8 && bytes <= 72;
  }, "Use a password of 8 to 72 characters.")
  .refine((value) => /[A-Za-z]/.test(value) && /\d/.test(value), "Use at least one letter and one number in the password.");

const sameAs = (data: { newPassword: string; confirmPassword: string }) => data.newPassword === data.confirmPassword;
const sameMessage = { path: ["confirmPassword"], message: "The two passwords do not match." };

// ---- log in with a mobile number and a password
export const passwordLoginSchema = z.object({ mobile: mobileField, password: passwordField });
export type PasswordLoginValues = z.infer<typeof passwordLoginSchema>;

// ---- set a password (or reset a forgotten one) with an OTP. All four fields always exist in the form (plain strings);
// each screen checks only the ones that are on it: first the mobile number, then the OTP and the new password.
const otpPasswordFields = z.object({ mobile: z.string(), otp: z.string(), newPassword: z.string(), confirmPassword: z.string() });
export type OtpPasswordValues = z.infer<typeof otpPasswordFields>;

const otpPasswordRequestSchema = otpPasswordFields.extend({ mobile: mobileField });
const otpPasswordSetSchema = otpPasswordFields
  .extend({ mobile: mobileField, otp: otpField, newPassword: newPasswordField })
  .refine(sameAs, sameMessage);

export function getOtpPasswordSchema(otpSent: boolean) {
  return otpSent ? otpPasswordSetSchema : otpPasswordRequestSchema;
}

// ---- change the password while logged in
export const changePasswordSchema = z
  .object({ currentPassword: passwordField, newPassword: newPasswordField, confirmPassword: z.string() })
  .refine(sameAs, sameMessage);
export type ChangePasswordValues = z.infer<typeof changePasswordSchema>;

// ---- the profile details
export const profileSchema = z.object({
  name: z.string().trim().min(1, "Enter your full name.").max(100, "The name must be 100 characters or fewer."),
  email: emailField,
});
export type ProfileValues = z.infer<typeof profileSchema>;
