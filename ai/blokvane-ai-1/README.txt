Blokvane AI 1: the small language model behind "Check a link or message" in Blokvane.

Blokvane downloads model.onnx and tokenizer.json from this folder once, checks each against the fingerprint
(SHA-256) written inside the extension (blokvane/lib/checkai.js), and runs the model on the person's own computer.
Nothing a person checks is ever sent anywhere.

What it is
  bert-small-phishing, a text classifier that says "safe" or "phishing". It reads English.
  model.onnx      onnx/model_quantized.onnx from https://huggingface.co/onnx-community/bert-small-phishing-ONNX
  tokenizer.json  from the same place
  config.json     from the same place
  The files are unchanged; model_quantized.onnx is only renamed.

Where it comes from
  An ONNX version, by the onnx-community organization, of David-Egea/bert-small-phishing
  (https://huggingface.co/David-Egea/bert-small-phishing), which was fine-tuned from prajjwal1/bert-small
  (https://huggingface.co/prajjwal1/bert-small).

License: MIT

  Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated
  documentation files (the "Software"), to deal in the Software without restriction, including without limitation
  the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and
  to permit persons to whom the Software is furnished to do so, subject to the following conditions:

  The above copyright notice and this permission notice shall be included in all copies or substantial portions of
  the Software.

  THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO
  THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
  AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF
  CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS
  IN THE SOFTWARE.
