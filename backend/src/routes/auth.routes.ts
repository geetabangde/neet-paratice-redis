import { Router } from "express";
import { adminForgotPassword, adminLogin, adminLogout, adminRefresh, adminResetPassword } from "../controllers/auth.controller";
import { loginRequestOtp, loginVerify, signupRequestOtp, signupVerify } from "../controllers/student-auth.controller";
import { adminForgotLimiter, adminLoginLimiter, adminRefreshLimiter, adminResetLimiter, otpRequestLimiter, otpVerifyLimiter } from "../middleware/rate-limit.middleware";

export const authRouter = Router();

authRouter.post("/admin/login", adminLoginLimiter, adminLogin);
// The page asks for a new access token with its HttpOnly refresh cookie; sign out ends the sign-in on the server
authRouter.post("/admin/refresh", adminRefreshLimiter, adminRefresh);
authRouter.post("/admin/logout", adminLogout);

// Forgot password: a link is sent to the admin's email, and the page of that link sets the new password
authRouter.post("/admin/forgot-password", adminForgotLimiter, adminForgotPassword);
authRouter.post("/admin/reset-password", adminResetLimiter, adminResetPassword);

// Students sign up and log in with a mobile number and an OTP: first ask for the OTP, then verify it
authRouter.post("/student/signup/request-otp", otpRequestLimiter, signupRequestOtp);
authRouter.post("/student/signup/verify", otpVerifyLimiter, signupVerify);
authRouter.post("/student/login/request-otp", otpRequestLimiter, loginRequestOtp);
authRouter.post("/student/login/verify", otpVerifyLimiter, loginVerify);
