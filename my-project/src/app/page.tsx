import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";

export default function Home() {
  return (
    <div className="min-h-screen bg-zinc-50 dark:bg-zinc-950 flex flex-col items-center justify-center p-8">
      <div className="w-full max-w-2xl flex flex-col gap-8">
        <div className="flex flex-col gap-2">
          <Badge className="w-fit">Session 4</Badge>
          <h1 className="text-4xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
            Jazz Coach
          </h1>
          <p className="text-lg text-zinc-500 dark:text-zinc-400">
            Your daily saxophone practice coach. Coming soon.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Session Brief</CardTitle>
              <CardDescription>Structured plan with timing and variations</CardDescription>
            </CardHeader>
            <CardContent>
              <Badge variant="outline">Coming soon</Badge>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Practice Chat</CardTitle>
              <CardDescription>Build inventory and get coaching mid-session</CardDescription>
            </CardHeader>
            <CardContent>
              <Badge variant="outline">Coming soon</Badge>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Session Log</CardTitle>
              <CardDescription>Rate items and sync back to Notion</CardDescription>
            </CardHeader>
            <CardContent>
              <Badge variant="outline">Coming soon</Badge>
            </CardContent>
          </Card>
        </div>

        <div className="flex gap-3">
          <Button disabled>Start Practice Session</Button>
          <Button variant="outline" disabled>View Practice Log</Button>
        </div>
      </div>
    </div>
  );
}
