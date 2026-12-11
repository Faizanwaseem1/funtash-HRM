/**
 * Feature switches. Set a value to `true` and redeploy to turn the feature back on.
 *  - videoMeetings: Video Meetings page (admin + employee portal), meeting links and the meeting APIs.
 */
export const FEATURES = {
  videoMeetings: false,
} as const;

/** 404 response used by API routes of a switched-off feature. */
export function featureOff() {
  return new Response(JSON.stringify({ error: 'This feature is not available.' }), {
    status: 404,
    headers: { 'content-type': 'application/json' },
  });
}
