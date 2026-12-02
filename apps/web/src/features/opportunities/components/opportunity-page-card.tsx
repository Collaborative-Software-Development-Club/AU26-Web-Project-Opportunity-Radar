
import { CategoryView, OpportunityView } from '@radar/contracts';
import { ReactNode } from 'react';
import { opportunityPageDetails } from './opportunity-page-details';
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Link } from 'react-router';
import { SaveButton } from './save-button';
import { useApplied } from '@/features/applied/use-applied';

const DAY = 86_400_000;

//logic & flow here can be improved
const formatDate = (data: OpportunityView): ReactNode =>{
  let posted: string = "";
  let apply: string = "";
  if(data.postedAt !== null){
    let dPosted: Date = new Date(Date.parse(data.postedAt));
    posted = `Created on ${dPosted.getMonth()+1}/${dPosted.getDate()}/${dPosted.getFullYear()}`;
    if(data.applicationDeadline !== null){
      posted += " - ";
    }
  }
  if(data.applicationDeadline !== null){
    let dApply: Date = new Date(Date.parse(data.applicationDeadline));
    apply = `${dApply.getMonth()+1}/${dApply.getDate()}/${dApply.getFullYear()}`;
    let dNow: Date = new Date(Date.now());

    if(dApply.getTime() < dNow.getTime()){
      return <p>{posted}<strong>Deadline Passed ({apply})</strong></p>
    } else if(dApply.getTime() - dNow.getTime() <= 7 * DAY){
      return <p>{posted}<strong>Apply by {apply}</strong></p>;
    }
  }
  return <p>{posted + (apply && "Apply by " + apply)}</p>;
}

const createCategoryBadges = (categories: CategoryView[]) =>{
    if(categories == null || categories.length == 0) return null;
    const badges = categories.map(element =>
        <Badge key={element.id}>{element.name}</Badge>
    )
    return(
        <span> {badges} </span>
    )
}

const createActiveBadges = (data:OpportunityView) => {
  if(data.status == null || data.status == undefined || data.status === "active"){
    return(
      <Badge variant="outline" className='p-5'>Active</Badge>
    )
  } else if(data.status === "expired"){
    return(
      <Badge variant="destructive">Expired</Badge>
    )
  } else{
    return(
      <Badge variant="destructive">Closed</Badge>
    )
  }
}



// Placeholder: the detail view lands in "Web: Opportunity detail page".
export function opportunityPageCard(data:OpportunityView) {

if(data == null || data == undefined) return null;
  return <OpportunityPageCardView data={data} />;
}

function OpportunityPageCardView({ data }: { data: OpportunityView }) {
  const { isApplied, askIfApplied } = useApplied();
  const visit = (url: string) => {
    window.open(url, "_blank", "noopener,noreferrer");
    askIfApplied({ id: data.id, title: data.title });
  };
  return (
    <Card className="flex items-stretch gap-6 rounded-2xl border-2 shadow-none">
        <CardHeader>
            <CardDescription>
              {data.organizationId !== null && <Link to={`/organizations/${data.organizationId}`}>
                {data.organization?.logoUrl == null ? <h2 className='text-teal-800 underline font-bold'> {data?.organization?.name} </h2>:<img src={data.organization.logoUrl} alt={data.organization.name} />}
              </Link>}
            </CardDescription>
            <CardTitle className="text-teal-800 font-serif text-lg leading-snug text-5xl font-bold">
                {data.title}
            </CardTitle>
            <CardDescription className='grid grid-cols-1 w-1/3 gap-2'>
                <Button className="button button-secondary" onClick={() => visit(data.sourceUrl)}>View Source</Button>
                <span> Categories: {createCategoryBadges(data.categories)} </span>
            </CardDescription>
            <CardDescription>
              {formatDate(data)} 
            </CardDescription>
            <CardDescription className="flex gap-2 items-stretch">
                    <Button hidden={!(data.status == "active")} className="button button-primary" onClick={() => visit(data.applicationUrl)}>Apply</Button>
                    {createActiveBadges(data)}
                    {isApplied(data.id) && <Badge>Applied</Badge>}
                    <SaveButton opportunity={data} />
            </CardDescription>
        </CardHeader>
        {opportunityPageDetails(data)}
    </Card>
  );
}
