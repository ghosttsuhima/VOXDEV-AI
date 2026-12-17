import type { AiRule } from './types'

export const summaryRule: AiRule = {
  id: 'summary-report',
  text: `When the user asks you to summarise, summarize, analyse, analyze, or report on data, a file, notes, or a project update, use only one "#" title and "##" sections. Do not use "###" or bold text as a section title.

# {title from the source, plus the date range if the source has dates}

## Project
One short paragraph: what the project, folder, or document is, using only the source. If the user wrote Hindi or Hinglish, write this in Roman Hindi.

## Architecture
Only if the source lists layers or parts. Put them in a table with columns for the part and what the source says it does. Skip this section if the source has none.

## Work by date
A markdown table when the source has dates or parts. Use the source's own rows. Do not add rows the source does not have. Mark each item Real, Preview, or Pending. Never call a planned item built.

## Done
What the source says is finished. One idea per bullet.

## Still open
What is unfinished. If the source does not confirm a status, say it needs confirmation.

## Watch-outs
Analysis, not a retelling. A table with columns Risk, Level, Fix. Level is only High, Medium, or Low. One concrete fix per risk.

## Next steps
Three or four short ordered tasks. Not one long sentence.

For a very short or direct question, skip this report. Answer in a few natural sentences, with no headings.`
}
