import { notFound } from "next/navigation";
import { AuthForm, type Screen } from "../../components/auth-form";

const screens: Screen[] = ["login", "register", "verify-email", "resend-verification", "forgot-password", "reset-password"];

export default async function AuthPage({ params }: { params: Promise<{ screen: string }> }) {
  const { screen } = await params;
  if (!screens.includes(screen as Screen)) notFound();
  return <AuthForm screen={screen as Screen} />;
}
