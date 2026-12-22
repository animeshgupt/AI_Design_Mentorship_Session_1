import { redirect } from "next/navigation";
import PracticeApp from "@/components/PracticeApp";
import { Welcome } from "@/components/ProfileForm";
import { currentPerson } from "@/lib/people";

// Rendered per person, never built ahead of time
export const dynamic = "force-dynamic";

export default async function Home() {
  const person = await currentPerson();
  if (!person) redirect("/login?error=not-invited");
  const { instrument } = person;
  if (!instrument) return <Welcome person={person} />;
  return (
    <div className="min-h-screen bg-background">
      <main className="p-4 transition-[padding] duration-200 ease-out motion-reduce:transition-none lg:p-8 lg:pr-[calc(2rem+var(--coach-w,0px))]">
        <PracticeApp person={{ ...person, instrument }} />
      </main>
    </div>
  );
}
