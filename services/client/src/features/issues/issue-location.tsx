import { MapPin } from "lucide-react";
import { BuildingView } from "@/shared/components/building/building-view";
import { t } from "@/shared/i18n";
import { buildingLayout, floorOf } from "@/shared/lib/building";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/shared/ui/card";

/** Where an issue or report is: its building, with the area's floor highlighted (read from the area's name). */
export function IssueLocation({ areaLabel, buildingName }: { areaLabel: string; buildingName: string }) {
  const floor = floorOf(areaLabel);
  return (
    <Card>
      <CardHeader>
        <CardTitle role="heading" aria-level={2} className="flex items-center gap-2 text-base">
          <MapPin className="size-4" aria-hidden />
          {t.issues.where}
        </CardTitle>
        <CardDescription>{floor === null ? areaLabel : `${areaLabel} · ${t.building.floor(floor)}`}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-2">
        <BuildingView name={buildingName} floors={buildingLayout([floor])} highlight={floor} />
        <p className="text-muted-foreground text-xs">{t.building.assumption}</p>
      </CardContent>
    </Card>
  );
}
