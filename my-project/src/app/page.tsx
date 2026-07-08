import { Badge } from "@/components/ui/badge";
import PracticeApp from "@/components/PracticeApp";
import { ThemeToggle } from "@/components/theme-toggle";

export default function Home() {
  return (
    <div className="min-h-screen bg-background">
      <header className="sticky top-0 z-20 flex h-16 items-center justify-between border-b border-border bg-background px-4 lg:px-8">
        <div className="flex items-center gap-3">
          <span className="font-heading text-lg font-semibold tracking-wider uppercase text-foreground">
            Jazz Coach
          </span>
          <Badge variant="outline">Session 4</Badge>
        </div>
        <ThemeToggle />
      </header>

      <main className="p-4 lg:p-8">
        <PracticeApp />
      </main>
    </div>
  );
}
