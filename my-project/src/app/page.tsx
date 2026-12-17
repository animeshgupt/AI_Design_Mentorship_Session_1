import PracticeApp from "@/components/PracticeApp";

export default function Home() {
  return (
    <div className="min-h-screen bg-background">
      <main className="p-4 transition-[padding] duration-200 ease-out motion-reduce:transition-none lg:p-8 lg:pr-[calc(2rem+var(--coach-w,0px))]">
        <PracticeApp />
      </main>
    </div>
  );
}
