// Edition production credits are not evidence of a different story creator.
// Ignore only explicitly labelled credits, never unlabelled names or unknown roles.
export function catalogCreatorIdentity(author: string): string {
  const normalized=author.normalize('NFKC').toLowerCase();
  // A role attached to a conjunction is ambiguous: preserve the attribution.
  return (/\s(?:&|and)\s/.test(normalized) ? normalized : normalized
    .replace(/[^,;()]+\(\s*(?:translator|translation|letterer|lettering|editor|editing|colorist|colourist|cover artist)\s*\)/g, ''))
    .replace(/^[,;\s]+|[,;\s]+$/g, '').replace(/\s+/g, ' ').trim();
}

export function matchesVerifiedCreator(author: string, verifiedAuthor: string): boolean {
  const identity = catalogCreatorIdentity(author);
  return !!author.trim() && (identity ? identity === catalogCreatorIdentity(verifiedAuthor)
    : /\(\s*(?:translator|translation|letterer|lettering|editor|editing|colorist|colourist|cover artist)\s*\)/i.test(author));
}
