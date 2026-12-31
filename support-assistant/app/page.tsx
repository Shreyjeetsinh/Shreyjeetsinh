import { Chat } from "@/components/chat";
import { Dashboard } from "@/components/dashboard";
import { currentUser } from "@/lib/session";

export default async function HomePage() {
  const user = await currentUser();
  return (
    <div className="flex flex-1 items-start">
      <Dashboard user={user} />
      <Chat key={user.id} user={user} />
    </div>
  );
}
