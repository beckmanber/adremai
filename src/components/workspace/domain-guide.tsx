import { Icon } from "./kit";
import { domainGuide } from "@/lib/app/domain-guide";

export function DomainGuide() {
  return (
    <details className="domain-guide">
      <summary>
        <Icon name="guide" />
        {domainGuide.title}
        <span aria-hidden="true" className="guide-chevron"><Icon name="chevron" /></span>
      </summary>
      <div className="guide-content">
        <p>{domainGuide.introduction}</p>
        <ol>{domainGuide.steps.map(step => (
          <li key={step.title}><h4>{step.title}</h4><p>{step.body}</p></li>
        ))}</ol>
      </div>
    </details>
  );
}
