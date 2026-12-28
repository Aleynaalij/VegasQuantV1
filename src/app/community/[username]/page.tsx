import { redirect } from "next/navigation";
/** Legacy member bookmarks no longer open public member profiles.
 * Own identity/photo editing remains in Account, not another person's route. */
export default function Page() {
  redirect("/community");
}
