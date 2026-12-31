import Link from "next/link";
import { buttonLook, Empty } from "@/components/ui";

export default function Missing() {
  return (
    <main>
      <Empty title="There's no page here" action={<Link href="/" className={buttonLook()}>Go to Threads</Link>} />
    </main>
  );
}
