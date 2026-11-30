import { Clock } from "lucide-react";
import { t } from "@/shared/i18n";
import { Badge } from "@/shared/ui/badge";

/** "Awaiting your response", marked with icon and text, never colour alone (NFR-07). */
export function AwaitingBadge() {
  return (
    <Badge>
      <Clock aria-hidden />
      {t.requests.awaitingYou}
    </Badge>
  );
}
