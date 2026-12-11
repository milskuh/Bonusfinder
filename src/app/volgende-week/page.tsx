// /volgende-week: every supermarket's offers for next week on one page, with
// per store whether its new folder is out (AllNextWeekLanding). A static
// segment, so it wins over /[slug]. Also where the home feed's week toggle goes
// (filterPath). ISR like the store pages.
import type { Metadata } from "next";
import { AllNextWeekLanding } from "@/components/seo/all-next-week-landing";
import { getNextWeekOverview } from "@/lib/queries/landing";
import { allStoresNextWeekCopy } from "@/lib/next-week";
import { NEXT_WEEK_PATH, openGraphFor } from "@/lib/seo";

export const revalidate = 1800;

export async function generateMetadata(): Promise<Metadata> {
  const { title, description } = allStoresNextWeekCopy((await getNextWeekOverview()).stores);
  return {
    title: { absolute: title },
    description,
    alternates: { canonical: NEXT_WEEK_PATH },
    openGraph: openGraphFor({ title, description, path: NEXT_WEEK_PATH }),
  };
}

export default function AllNextWeekPage() {
  return <AllNextWeekLanding />;
}
