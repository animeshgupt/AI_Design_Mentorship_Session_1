import { redirect } from "next/navigation";
import PracticeApp from "@/components/PracticeApp";
import { currentPerson } from "@/lib/people";

// Rendered per person, never built ahead of time
export const dynamic = "force-dynamic";

export default async function Home() {
  const person = await currentPerson();
  if (!person) redirect("/login?error=not-invited");
  return (
    <div className="min-h-screen bg-background">
      <main className="p-4 transition-[padding] duration-200 ease-out motion-reduce:transition-none lg:p-8 lg:pr-[calc(2rem+var(--coach-w,0px))]">
        <PracticeApp person={person} />
      </main>
    </div>
  );
}
