import { OrganizationDetail } from "@radar/contracts"
import { OpportunityGrid } from "@/features/opportunities/components/opportunity-grid";
import { Button } from "@/components/ui/button";

export function OragnizationPageDetails(data: OrganizationDetail){
    return(
        <>
            <div className="flex flex-wrap items-center justify-between gap-6">
                {data.logoUrl === null ? <h1 className="text-teal-800 font-serif text-5xl font-bold">{data.name}</h1> : <img src={data.logoUrl} alt={data.name} />}
                {data.websiteUrl !== null && (
                    <Button variant="outline" nativeButton={false} render={<a href={data.websiteUrl} target="_blank" rel="noopener noreferrer" />}>
                        Visit Website
                    </Button>
                )}
            </div>
            {data.opportunities.length > 0 && (
                <section className="flex flex-col gap-4">
                    <h2 className="font-serif text-2xl font-semibold">Opportunities</h2>
                    <OpportunityGrid opportunities={data.opportunities} />
                </section>
            )}
        </>
    )
}
