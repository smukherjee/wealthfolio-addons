# Scan Receipt

Photograph a bill, or choose a payment screenshot or card alert, and add it to
the bank or card account it was paid from.

- Text is read on the device (Tesseract, English). The image is not uploaded or stored.
- A screenshot of an order history (tested on a food delivery app's "Your Orders") gives one entry per order.
  Choose overlapping screenshots together and each order counts once. Orders cut off at an edge are left out.
- Each image is read at least twice; an amount the readings disagree on is marked for you to check.
- You review every entry before it is saved. The amount as printed is shown beside the number read.
- The account is chosen by the last four digits or bank named on the image, then by what you chose last time.
- It warns when the account already has the same amount within three days, or the same UPI reference.

## Install

1. `pnpm bundle` makes `receipt-capture-addon.zip`.
2. On the phone or computer: Settings → Add-ons → install from file, choose the zip and approve.

Needs Wealthfolio 3.14.0 or later, and iOS 16.4 or later on iPhone.

## Limits

- Printed and on-screen English text. Handwriting, crumpled or faded paper and other scripts read poorly.
- Indian dates (day first) and rupee signs are expected.
- Line items are not split. Order lists are recognised by their "Order placed on" lines.

## Third-party

Contains [tesseract-wasm](https://github.com/robertknight/tesseract-wasm) (BSD-2-Clause) and
Tesseract OCR with its English model (Apache-2.0).
