import { ActionForm } from "@/components/client";
import { signIn } from "../actions";
import { Card, Field, inputClass, Mark, Note } from "@/components/ui";
import { env } from "@/lib/env";

export const dynamic = "force-dynamic";

export default function Login() {
  return (
    <main className="flex min-h-dvh items-center justify-center p-4">
      <Card className="w-full max-w-sm">
        <div className="flex flex-col gap-5 p-6">
          <Mark className="size-8" />
          <h1 className="text-[27px]">Sign in</h1>
          {env.password() ? (
            <ActionForm action={signIn} button="Sign in">
              <Field label="Password">
                <input name="password" type="password" required autoFocus autoComplete="current-password" className={inputClass} />
              </Field>
              <p className="text-[13px] text-muted">npm run setup printed it. It&apos;s also APP_PASSWORD in the .env.local file.</p>
            </ActionForm>
          ) : (
            <Note tone="amber">Run npm run setup first. It makes your password.</Note>
          )}
        </div>
      </Card>
    </main>
  );
}
