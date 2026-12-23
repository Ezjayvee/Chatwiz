export const dynamic = "force-dynamic";

export default function PrivacyNotice() {
  const controller = process.env.PRIVACY_CONTROLLER;
  const contact = process.env.PRIVACY_CONTACT;
  return <article className="panel stack">
    <h1>Privacy notice</h1>
    <p>Effective 22 December 2026</p>
    {controller && <p>Personal information controller {controller}.</p>}
    {!controller && <p>This development instance awaits its operator’s controller and contact details.</p>}
    <h2>Account information</h2>
    <p>ChatWiz uses your email to manage your account and send verification and password reset messages. Your profile can include a handle, display name, contact information, bio and avatar. Your visibility setting controls who can open it.</p>
    <h2>Workspace activity</h2>
    <p>Active members can see the member directory, administrator announcements, and reactions. Your name and handle appear in the directory even when your profile is private.</p>
    <p>Direct messages are restricted to participants. Chat participants can see online status, typing indicators and message receipts. Group members can read messages from when they joined. Administrators can manage group membership and see group rosters. Group membership changes and administrative actions are logged.</p>
    <h2>Optional location sharing</h2>
    <p>For safety and coordination, workspace administrators can see your last shared position, name, update time and accuracy. Each map request is audited. OpenStreetMap serves map tiles and receives the map areas requested by the administrator.</p>
    <p>Sharing requires your permission. Only the latest position is kept. Check Location for the current expiry period. Stop sharing pauses updates from this tab. Your last position may remain visible until the server confirms removal or the position expires. Closing the tab pauses updates. The rest of ChatWiz works with sharing off. Consent and withdrawal records contain no coordinates.</p>
    <h2>Service providers and retention</h2>
    <p>Database hosts and email providers process information needed to run the service. ChatWiz keeps your profile while your account is active. Session and email tokens expire. Deleting your account removes account, profile, and associated community content from the live database. Moderation records can retain pseudonymous identifiers and operational reasons. Contact the operator for retention and backup details.</p>
    <h2>Your rights</h2>
    <p>You can change your information, request access, correction or an export, and delete your account in Account settings. You may also raise a concern with the Philippine National Privacy Commission.</p>
    {contact && <p>Privacy contact <a className="text-link" href={`mailto:${contact}`}>{contact}</a>.</p>}
  </article>;
}
