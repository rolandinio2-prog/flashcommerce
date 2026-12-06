import { redirect } from "next/navigation";

/** W4: people are managed in Administración › Equipo. */
export default function Page() {
  redirect("/admin?section=team&team=operators");
}
