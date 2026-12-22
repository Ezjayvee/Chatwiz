import Link from "next/link";

export default function RegisterPage() {
  return <section className="panel stack">
    <h1>Join by invitation</h1>
    <p>Ask your organization administrator for an invitation. Open the link from your email to create an account.</p>
    <Link className="button" href="/login">Sign in</Link>
  </section>;
}
