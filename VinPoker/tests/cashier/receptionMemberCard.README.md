# Reception existing-guest card operations (pending release)

The selected /reception customer now has an explicit card-reissue panel. Opening
it reads the exact current club/member profile; it does not load every customer's
card history during search. A nonempty reason and card are required. The current
server name/link is retained; this form does not edit name, phone or CCCD.

CardIssuanceActions reuses the existing per-backend/actor/club durable journal,
Web Lock, exact request identity, GET-only recovery and cancellation contract.
Its optional createLabel changes only the button text. Reception opts into GET-only
settled-request reopening for the selected member; canCreate gates only new requests,
so reading an earlier receipt does not require a new reason. NULL/denied reads keep
the settled journal without submission or automatic printing. Cashier keeps its existing
label and behavior. Reception records first and exposes a separate explicit
preview/print action after a matching actor/club/member receipt and current read.

ReceptionCardPrintPanel is consumed by both creation and reissue. It checks current
profile before loading shared club/design assets and again before window.print.
Changed name/card/link or unavailable authority/assets blocks dispatch. The same
CR80 front/back renderers and device/club configuration are retained. A new print
intent clears other reception print surfaces and invalidates unfinished older
attempts, so two open guest flows cannot leave two different cards in print media.
The preview scales to available width. Contact/CCCD remain outside print surfaces.

Related 90 component/library cases passed, including the existing Cashier paths,
creation recovery, late profile change before dispatch and two open print flows.
New cases were observed failing before implementation. Native browser, full
project typecheck/build and physical-device qualification are tracked separately;
component success is not a native or production PASS.

History currently shows the existing RPC's latest 50 club requests, explicitly
labelled. It is not complete/searchable all-guest history and does not provide
arbitrary historical reprint selection. Those remain open, along with physical
printing, portraits, verified app registration links, boss inbox, final420/421
qualification and approved critical activation. No new SQL migration is added.
Parent source: d46b9de840229606ad37580c4e31b62d3dc9b215 / Draft #1885.
