-- Run once in Supabase SQL Editor after enabling Cron.
-- Match this 24-hour interval to LOCATION_RETENTION_HOURS before scheduling.
SELECT cron.schedule('chatwiz-location-expiry', '* * * * *', $job$
  DELETE FROM public."OrgLocation" WHERE "capturedAt" <= timezone('UTC', now()) - interval '24 hours';
$job$);
SELECT cron.schedule('chatwiz-expiry', '13 * * * *', $job$
  DELETE FROM public."RateBucket" WHERE "expiresAt" <= timezone('UTC', now());
  DELETE FROM public."MessageEvidence" WHERE "expiresAt" <= timezone('UTC', now());
  DELETE FROM public.auth_tokens WHERE "expiresAt" <= timezone('UTC', now());
  DELETE FROM public.sessions WHERE "expiresAt" <= timezone('UTC', now());
  DELETE FROM public."ThreadImage" WHERE "threadId" IS NULL AND "createdAt" < timezone('UTC', now()) - interval '1 hour';
  DELETE FROM public."OrgAttachment" WHERE "postId" IS NULL AND "createdAt" <= timezone('UTC', now()) - interval '1 hour';
$job$);
