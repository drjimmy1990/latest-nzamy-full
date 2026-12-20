import PublicEntityTeam from "@/components/dashboard/entity/PublicEntityTeam";

// B 5.7 (owner v10, 19 Dec 2026): the members of this account — invite, role, suspend, remove.
export default function TeamPage() {
  return <PublicEntityTeam kind="government" />;
}
