// For trying out the end of a test without waiting: TEST_DURATION_SECONDS replaces the length of every test and of the practice
// timer, while the screens still show the minutes that were set. It is for a developer's computer only, so a live server
// (NODE_ENV=production) ignores it, and the server says so loudly at start when it is in use.
export function testDurationOverrideSeconds(): number | null {
  if (process.env.NODE_ENV === "production") return null;
  const seconds = Number(process.env.TEST_DURATION_SECONDS?.trim());
  return Number.isInteger(seconds) && seconds > 0 ? seconds : null;
}
