/**
 * Detects common in-app webviews (Instagram, TikTok, Facebook, Line, WeChat)
 * where blob/file downloads are frequently blocked (PRD Section 12).
 */
export function isInAppWebview(userAgent = navigator.userAgent): boolean {
  return /\b(Instagram|FBAN|FBAV|FB_IAB|TikTok|BytedanceWebview|musical_ly|Line\/|MicroMessenger)\b/i.test(
    userAgent,
  );
}
