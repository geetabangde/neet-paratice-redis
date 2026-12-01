import { Router } from "express";
import { adminLogin } from "../controllers/auth.controller";
import { loginRequestOtp, loginVerify, signupRequestOtp, signupVerify } from "../controllers/student-auth.controller";
import { adminLoginLimiter, otpRequestLimiter, otpVerifyLimiter } from "../middleware/rate-limit.middleware";

export const authRouter = Router();

authRouter.post("/admin/login", adminLoginLimiter, adminLogin);

// Students sign up and log in with a mobile number and an OTP: first ask for the OTP, then verify it
authRouter.post("/student/signup/request-otp", otpRequestLimiter, signupRequestOtp);
authRouter.post("/student/signup/verify", otpVerifyLimiter, signupVerify);
authRouter.post("/student/login/request-otp", otpRequestLimiter, loginRequestOtp);
authRouter.post("/student/login/verify", otpVerifyLimiter, loginVerify);
