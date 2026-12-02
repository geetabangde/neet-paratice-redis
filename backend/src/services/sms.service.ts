// Sends the OTP to the student's phone. OTP_MODE decides how:
//
//   OTP_MODE=demo    no SMS is sent; the OTP is handed back so the website can show it on screen.
//                    Anyone can then log in as any phone number, so use it only for testing.
//   OTP_MODE=msg91   the OTP is sent as an SMS through MSG91 (https://msg91.com), see below.
//   anything else    real mode without a provider: sending fails with a clear message.
//
// MSG91. In India an SMS can only be sent from a template that is approved under DLT, so the wording of the message is made in
// the MSG91 dashboard (the template holds the OTP as ##OTP##), not here. This code sends the OTP of this site into that template.
// It needs three things from the MSG91 account, set in .env (never written into the code):
//   MSG91_AUTH_KEY     the Authkey of the account (MSG91 dashboard > your name > Authkey)
//   MSG91_TEMPLATE_ID  the id of the approved OTP template
//   MSG91_COUNTRY_CODE the country code put before the 10-digit number (default 91)
// Optional: MSG91_OTP_EXPIRY_MINUTES (shown in the template, if it uses ##OTP_EXPIRY##) and MSG91_API_URL (only for tests).

export type OtpMode = "demo" | "msg91" | "off";

export function otpMode(): OtpMode {
  const mode = process.env.OTP_MODE?.trim().toLowerCase();
  return mode === "demo" ? "demo" : mode === "msg91" ? "msg91" : "off";
}

export function isDemoOtpMode(): boolean {
  return otpMode() === "demo";
}

export class SmsNotConfiguredError extends Error {
  constructor(message = "No SMS provider is connected") {
    super(message);
  }
}

// The provider did not send the SMS (it refused, answered badly or could not be reached)
export class SmsSendError extends Error {}

const MSG91_URL = "https://control.msg91.com/api/v5/otp";
const MSG91_TIMEOUT_MS = 10_000;

function msg91Settings(): { authKey: string; templateId: string } | null {
  const authKey = process.env.MSG91_AUTH_KEY?.trim();
  const templateId = process.env.MSG91_TEMPLATE_ID?.trim();
  return authKey && templateId ? { authKey, templateId } : null;
}

// Sends one OTP through the "Send OTP" call of MSG91. The OTP is made by this site (and checked here), MSG91 only delivers it.
async function sendWithMsg91(mobile: string, otp: string): Promise<void> {
  const settings = msg91Settings();
  if (!settings) throw new SmsNotConfiguredError("OTP_MODE=msg91 needs MSG91_AUTH_KEY and MSG91_TEMPLATE_ID");

  const country = (process.env.MSG91_COUNTRY_CODE ?? "91").replace(/\D/g, "") || "91";
  const query = new URLSearchParams({ template_id: settings.templateId, mobile: `${country}${mobile}`, authkey: settings.authKey, otp });
  const expiry = process.env.MSG91_OTP_EXPIRY_MINUTES?.trim();
  if (expiry && /^\d{1,3}$/.test(expiry)) query.set("otp_expiry", expiry);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), MSG91_TIMEOUT_MS);
  try {
    const response = await fetch(`${process.env.MSG91_API_URL?.trim() || MSG91_URL}?${query}`, {
      method: "POST",
      headers: { authkey: settings.authKey, "Content-Type": "application/json", Accept: "application/json" },
      body: "{}",
      signal: controller.signal,
    });
    const reply = (await response.json().catch(() => null)) as { type?: string; message?: string } | null;
    if (!response.ok || reply?.type !== "success") {
      // What MSG91 said goes to the log (it explains a wrong key or template). The OTP and the key are never logged.
      throw new SmsSendError(`MSG91 did not send the OTP (HTTP ${response.status}): ${String(reply?.message ?? "no message").slice(0, 200)}`);
    }
  } catch (error) {
    if (error instanceof SmsSendError) throw error;
    throw new SmsSendError(error instanceof Error && error.name === "AbortError" ? "MSG91 did not answer in time" : "MSG91 could not be reached");
  } finally {
    clearTimeout(timer);
  }
}

// Returns the OTP when it should be shown on screen (demo mode), otherwise null
export async function sendOtpSms(mobile: string, otp: string): Promise<string | null> {
  const mode = otpMode();
  if (mode === "demo") return otp;
  if (mode === "msg91") {
    await sendWithMsg91(mobile, otp);
    return null;
  }
  throw new SmsNotConfiguredError();
}

// Printed once at startup so nobody forgets that demo mode is on, and so a missing MSG91 setting is seen at once
export function logOtpMode(): void {
  const mode = otpMode();
  if (mode === "demo") {
    console.warn("OTP_MODE=demo: OTPs are shown on screen and no SMS is sent. Do not use this for real students.");
  } else if (mode === "msg91") {
    if (msg91Settings()) console.log("OTP_MODE=msg91: OTPs are sent by SMS through MSG91.");
    else console.warn("OTP_MODE=msg91, but MSG91_AUTH_KEY or MSG91_TEMPLATE_ID is missing: OTP requests will fail until both are set.");
  } else {
    console.warn("OTP_MODE is empty: no SMS provider is connected, so OTP requests fail. Set OTP_MODE=msg91 (and the MSG91 settings) or OTP_MODE=demo.");
  }
}
