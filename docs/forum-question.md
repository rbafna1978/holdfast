# Devpost forum question (draft, Rishit posts it)

**Title:** Can a partner write be confirmed on the calling page instead of in the partner's window?

Hi, I have a question about writes on a partner site.

The README says a shared write, such as a booking, opens the partner's own window, where the visitor confirms it. I can't find that rule in the MVP spec. Section 3.1 says the runtime must show the user the destination and arguments before a write, and it calls cross-site action transport an extension.

In my entry, one plan can book at several partner sites. Each partner has a public MCP endpoint that accepts calls from my site's origin. My page shows one dialog that lists every partner origin, the exact item, date and price, and the total. Nothing is sent until the visitor confirms. After that my page's code (not the model) calls each partner's MCP tools. The partners are my own demo sites, with no sign-in or payment.

1. Is that spec compliant, or does every partner write need a confirmation in the partner's own window?
2. If both are allowed, would judges mark the single dialog down compared with partner windows?

I also have a version that opens each partner's window, so I can switch if needed. Thanks!
