import { redirect } from "next/navigation";
import Studio from "@/components/Studio";
import { ToastProvider } from "@/components/ToastProvider";
import { auth } from "@/lib/auth";

export const dynamic = "force-dynamic";

export default async function StudioPage() {
  // GitHub sign-in is optional in local development, mandatory in production.
  const githubEnabled = Boolean(process.env.GITHUB_ID && process.env.GITHUB_SECRET);
  if (githubEnabled) {
    const session = await auth();
    if (!session?.user) redirect("/register");
  }
  return <ToastProvider><Studio /></ToastProvider>;
}
