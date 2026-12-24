import { redirect } from "next/navigation";

export default function ChatPage() {
  // The optional job-scoped chat assistant now lives inside the main workspace.
  redirect("/");
}
