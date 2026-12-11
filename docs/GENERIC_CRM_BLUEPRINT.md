# Generic CRM product blueprint

Reviewed on 11 December 2026 against the public Bitrix24 documentation repository at commit `f8b39c8fd27f96b6b81d6227da0a8479704ed830` and TSG CRM main at `a71e38c`. The comparison covers documented CRM workflows. It uses public material and the local source tree.

## What the product should do

A sales team should be able to capture an enquiry, qualify it, create a deal for an individual or a business, hand it over, finish follow-ups, and see what converted. Use a single record pattern across the product with a short summary, a next action and a filterable timeline. Begin with Sales templates. Add Service and Renewals through configurable fields and stages.

| Workflow | Bitrix24 behavior | TSG CRM today | Product requirement |
|---|---|---|---|
| Enquiry to deal | Convert a lead into linked CRM records. Related records are accessible from the source. | Lead intake merges repeat enquiries. The Sales demo has separate accounts, contacts and deals with no lead-to-deal link. | Convert a qualified lead once. Reuse a confirmed matching contact, make the account optional for an individual, link the new deal to the original enquiry, and preserve the source and dates. |
| Deal worklist and board | List and Kanban views use filters and configurable fields. The board exposes value, stage and planned activities. | The core board lists recent leads. The personal demo has fixed deal stages, a board and a separate dashboard. | Offer List and Board over the same Deals dataset. Start with Owner, Stage and Next follow-up filters. Add personal favorites or saved views, keyboard-friendly stage changes and required loss reasons. Keep currency totals distinct. |
| Record timeline and tasks | The record timeline shows notes, activities, stage changes and automation events. Linked activity can be completed from My activities. | Core Lead detail has Activity, Follow-ups, Details and Contact. Sales Demo has deal notes and dated follow-ups. These are separate workflows. | Use one consistent timeline pattern. Show record changes, notes, task due dates and completion with actor and time. Completing a task from My Tasks should refresh the linked record. |
| Contacts, accounts and duplicates | Contacts, companies and deals can be linked. Duplicate control uses communication fields. | The core has a phone-keyed Customer and customer-to-company history. The demo has contact and account records. Demo deals require an account. | Support person-only and business deals. Show related deals and activity on contact and account records. Preview known matching phone or email before a merge. Record the decision and preserve provenance. |
| Team access and automation | CRM permissions cover objects, actions and configuration. Automation can move or copy deals between pipelines. | Core RLS already scopes dealership leads. Demo access is owner-only and owner labels are fictional. Core has lead-specific rules. | Define real workspace membership and server-side scopes for generic records. Add internal task/assignment rules first, with a preview and execution log. Model handoffs with explicit links and an idempotency key. |
| Reporting | Sales funnels support conversion, value and time in stage, with drill-down to records. | Core dashboard has daily lead rollups. Demo dashboard has basic deal counts, original-currency stage totals and overdue tasks. | Share clearly defined conversion and stage-aging metrics with drill-down. Track records without next actions. Build reporting on scoped rollups and stage history. |

## First release slice

1. Build the end-to-end **Qualified enquiry → Deal → Follow-up** workflow in a fictional workspace using one B2C enquiry and one B2B enquiry.
2. Offer a conversion preview showing the chosen contact, optional account, deal title, stage and owner. Capture source, provider event time when supplied, CRM receipt or record time, and source record reference. Never infer the original enquiry time from the CRM record time.
3. Write the deal, source link and conversion event atomically. Retrying the same conversion must return the same deal. Subsequent deals for the same contact are allowed when they refer to separate opportunities.
4. Put the stage, owner, next follow-up and provenance in the deal header. Include Overview, Activity and Related records. Create a dated task from the deal and complete it from My Tasks.
5. Provide a compact Deals list beside the board. Keep stage, owner and follow-up filters synchronized in the URL. Place stages, due dates and record actions in the same order on desktop and mobile.

### Release acceptance

- A B2C deal can be created without a business account. A B2B deal shows its linked company and person.
- Contact matching does not expose records outside the selected workspace. A mismatched account/contact pair is rejected by the database.
- Double-submit, retry, and two simultaneous conversion attempts produce one conversion record and one linked deal.
- A missing or unverified source or enquiry time is visible as such. An activity entry records task creation and completion against the same deal.
- Dummy desktop and 375 px mobile checks cover conversion, task completion, filtering and record navigation. Test fixtures stay isolated from ACR and dealership workflows.

## Build order after the first slice

1. **Shared team workspace** with real users, assignee queues, role tests and a searchable audit history. Keep test workspaces fictional and review membership and RLS before opening the implementation PR.
2. **Pipeline configurability and team worklists** with controlled custom fields, required stage fields, loss reasons, personal saved views, and safe bulk assignment with a preview.
3. **Automation and analytics** with rule previews, versioned execution history, duplicate-safe handoffs, conversion cohorts, stage aging and source attribution. Validate the problem cases where source, timestamps or permissions are ambiguous.
4. **Optional commercial workflows** such as quotes, invoices and more general workflow templates. Scope these to the requirements of each business before enabling production integrations.

## Performance and rollout

Use keyset pagination for growing lists and timelines. Render stage previews from bounded queries and use rollups for dashboard totals. A previous local test used 200,000 synthetic leads to inspect index choice. It did not measure authenticated, concurrent end-to-end traffic. Build a staging dataset of 100,000 and then 1,000,000 fictional records across workspaces with realistic stage and ownership skew. Measure desktop/mobile server response and visible content separately, including cold and warm runs. Suggested initial budgets for review are list/record p95 server response under 1 second, board under 1.5 seconds, and zero statement timeouts in the test window. Test mixed reads, writes and concurrent follow-up completion with the intended RLS enabled, and publish the measured results before raising traffic.

Ship the workflow behind the fictional workspace first. Review implementation migrations and RLS in their own PR, then test them in staging. Introduce production access in a later release after the permission and scale tests pass.

## Public references

- [Bitrix24 official REST repository at the reviewed commit](https://github.com/bitrix24/b24restdocs/tree/f8b39c8fd27f96b6b81d6227da0a8479704ed830/api-reference/crm)
- [Convert a lead](https://helpdesk.bitrix24.com/open/23499838/) and [CRM item forms](https://helpdesk.bitrix24.com/open/22879716/)
- [Kanban](https://helpdesk.bitrix24.com/open/25962255/) and [List view](https://helpdesk.bitrix24.com/open/25880331/)
- [Record timeline](https://helpdesk.bitrix24.com/open/25816403/) and [My activities](https://helpdesk.bitrix24.com/open/21648890/)
- [CRM permissions](https://helpdesk.bitrix24.com/open/24127550/), [Sales tunnels](https://helpdesk.bitrix24.com/open/20986600/) and [CRM analytics](https://helpdesk.bitrix24.com/open/24279544/)
