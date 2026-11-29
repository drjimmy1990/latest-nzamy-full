// /team/ashraf-abdelrazek — the address older article rows stored in
// author_url. His page is /team/ashraf-weeh (owner decision ٢٦٠): a permanent
// move (308), so links that carry the older address reach it.

import { permanentRedirect } from "next/navigation";
import { ASHRAF_WEEH } from "@/constants/authors";

export default function AshrafAbdelrazekMoved(): never {
  permanentRedirect(ASHRAF_WEEH.path);
}
