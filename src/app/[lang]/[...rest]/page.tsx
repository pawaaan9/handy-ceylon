import { notFound } from "next/navigation";

/** Nothing to show in advance: this never becomes a page. */
export const instant = false;

/** Every address no other page answers, so that "Page not found" is in the visitor's language. */
export default function UnknownPage() {
  notFound();
}
