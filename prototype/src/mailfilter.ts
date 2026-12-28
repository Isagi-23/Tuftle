// Finds emails that would let someone into an account: codes, resets, sign-in links and new-device alerts. The model never sees them.
// Words only, mostly English. It will miss some, and hide a few harmless ones; both are safer than guessing silently.
export type Letter = { from: string; subject: string; text: string; files?: string[] };
const tidy = (s: string) =>
  s
    .normalize("NFKC")
    .replace(
      /[\u00AD\u034F\u061C\u180E\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFE00-\uFE0F\uFEFF]/g,
      "",
    )
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u2010-\u2015]/g, "-")
    .replace(/[ \t\u00A0]+/g, " ");
const CODE = String.raw`(?:\d(?:[ -]?\d){3,7}\b|(?=[A-Z-]*\d)[A-Z0-9]{1,4}-[A-Z0-9]{3,8}\b|(?=[A-Z]*\d)(?=\d*[A-Z])[A-Z0-9]{5,8}\b)`;
const KIND = String.raw`(?:one[- ]?time|single[- ]use|verification|verify|security|authentication|authenticator|authoriz?s?ation|log-?in|login|sign-?in|sign-?on|passcode|2fa|mfa|two[- ](?:factor|step)|otp|recovery|backup)`;
const ANYWHERE = [
  new RegExp(
    String.raw`\b${KIND}[- ]?(?:\w+ )?(?:codes?|pass ?codes?|passwords?|pins?|tokens?)\b`,
    "i",
  ),
  /\bOTP\b/,
  /\b(?:magic|sign-?in|log-?in|login|password[- ]reset|one[- ]time|recovery) (?:link|url)\b/i,
  /\b(?:reset|recover|choose|create|set|change) (?:a |your |my |the )?(?:new )?(?:account )?(?:password|passcode|passphrase)\b/i,
  /\bpassword (?:reset|recovery|change request)\b|\bpassword (?:was|has been) (?:changed|reset)\b/i,
  /\b(?:new|unrecogni[sz]ed|unknown|unusual|suspicious) (?:device |browser |account )?(?:sign-?in|log-?in|login)\b|\b(?:unrecogni[sz]ed|unknown) device\b|\b(?:unusual|suspicious) (?:account )?activity\b|\bnew device (?:was |has been |is )?(?:added|detected|connected|signed|logged|linked|registered|used)\b/i,
  /\b(?:sign-?in|log-?in|login) (?:attempt|alert|detected|from (?:a |an )?(?:new|unrecogni[sz]ed|unknown)|on (?:a )?new)\b/i,
];
// "Code" alone is common ("discount code"), so here a number must sit close to it.
const NEAR = [
  new RegExp(
    String.raw`\b(?:code|pin|passcode|password)\b(?: \w+){0,4}[:\s]{0,4}(?:is |= ?)?\W{0,4}\b\d(?:[ -]?\d){3,7}\b`,
    "i",
  ),
  new RegExp(
    String.raw`\b\d(?:[ -]?\d){3,7}\b\W{0,3}(?: ?is)? (?:your|the) (?:\w+ ){0,3}(?:code|pin|passcode|password)\b`,
    "i",
  ),
  new RegExp(
    String.raw`\b(?:confirm|verify|sign in|log in|signing in|logging in|authenticate)\b[^.\n]{0,60}\b(?:code|pin)\b[\s\S]{0,40}${CODE}`,
  ),
];
const ADDRESS = /https?:\/\/[^\s"'<>)]+/gi,
  LINK =
    /(?:reset[-_]?pass|password[-_/]?reset|forgot|magic[-_]?link|verify[-_]?(?:email|account|login)|one[-_]?time|passwordless|[?&](?:otp|reset_token|login_token|magic)=)/i;
// In a long newsletter these are ordinary footer text. In a short email they are the point of it.
const SHORT = [
  /\b(?:click|tap|press|use|follow|open)\b[^.\n]{0,80}\b(?:sign|log) ?in\b/i,
  /\b(?:verify|confirm|activate|validate) (?:your|this|the) (?:e-?mail|account|identity|address|device|phone)\b/i,
  /^\W{0,3}\d(?:[ -]?\d){3,7}\W{0,3}$/m,
];

export function isSecurityMail(l: Letter): boolean {
  const subject = tidy(l.subject),
    text = tidy(l.text),
    names = tidy([l.from, ...(l.files ?? [])].join("\n")),
    all = `${subject}\n${text}`;
  return (
    [...ANYWHERE, ...NEAR].some((r) => r.test(all) || r.test(names)) ||
    (all.match(ADDRESS) ?? []).some((address) => LINK.test(address)) ||
    SHORT.slice(0, 2).some((r) => r.test(subject)) ||
    (text.length < 1500 && SHORT.some((r) => r.test(all)))
  );
}
