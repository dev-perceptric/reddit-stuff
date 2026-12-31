"use client";

import { useEffect } from "react";
import { Button } from "@/components/client";
import { Empty } from "@/components/ui";

export default function Broken({ error, reset }: { error: Error; reset: () => void }) {
  useEffect(() => console.error(error), [error]);
  return (
    <Empty title="This page didn't load" action={<Button onClick={reset}>Try again</Button>}>
      Your threads and settings are safe. If it happens again, the terminal running the app says why.
    </Empty>
  );
}
