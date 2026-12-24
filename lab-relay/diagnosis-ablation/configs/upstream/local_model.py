"""Offline Qwen2.5 adapter. No training, model downloads or generated code execution."""
import time

import torch
from torch import nn
import transformers
from transformers import AutoModelForCausalLM, AutoTokenizer


class Packed(nn.Module):
    """Groupwise affine int4 for the frozen transformer's dense layers."""
    group = 64

    def __init__(self, layer):
        super().__init__()
        matrix = layer.weight.to(device="cuda", dtype=torch.float32)
        rows, cols = matrix.shape
        if rows % 8 or cols % 128:
            raise ValueError("Expected aligned Qwen2.5 linear dimensions")
        blocks = matrix.reshape(rows, -1, self.group)
        low, high = blocks.amin(-1), blocks.amax(-1)
        scale = (high - low).clamp_min(1e-6) / 15
        zero = low + 8 * scale
        blocks.sub_(low[..., None]).div_(scale[..., None]).round_().clamp_(0, 15)
        q = matrix.to(torch.uint8)
        packed = torch._convert_weight_to_int4pack((q[:, ::2] << 4) | q[:, 1::2], 8)
        self.register_buffer("packed", packed)
        self.register_buffer("params", torch.stack([scale, zero], -1).transpose(0, 1).contiguous().bfloat16())
        self.register_buffer("bias", None if layer.bias is None else layer.bias.cuda())

    def forward(self, x):
        flat = x.reshape(-1, x.size(-1)).contiguous()
        y = torch._weight_int4pack_mm(flat, self.packed, self.group, self.params)
        if self.bias is not None:
            y = y + self.bias
        return y.reshape(*x.shape[:-1], -1)


def pack(module):
    for name, layer in module.named_children():
        if isinstance(layer, nn.Linear):
            setattr(module, name, Packed(layer))
        else:
            pack(layer)


class Local:
    @torch.no_grad()
    def __init__(self, path, *, int4=True):
        start = time.monotonic()
        self.tokenizer = AutoTokenizer.from_pretrained(path, local_files_only=True, padding_side="left")
        self.model = AutoModelForCausalLM.from_pretrained(
            path, local_files_only=True, dtype=torch.bfloat16, attn_implementation="sdpa").eval()
        if self.model.config.model_type != "qwen2":
            raise ValueError("This adapter expects Qwen2.5")
        if int4:
            pack(self.model.model)
        self.model.cuda()
        torch.cuda.synchronize()
        self.info = dict(model="Qwen2.5-7B-Instruct", precision="int4 group 64, BF16 embeddings/head" if int4 else "BF16",
                         gpu=torch.cuda.get_device_name(), torch=torch.__version__,
                         transformers=transformers.__version__, cuda=torch.version.cuda,
                         load_seconds=round(time.monotonic()-start, 3))

    @torch.inference_mode()
    def generate(self, prompts, limit):
        start = time.monotonic()
        text = [self.tokenizer.apply_chat_template(
            [{"role": "system", "content": "Reply with one compact JSON object only. No markdown."},
             {"role": "user", "content": p}], tokenize=False, add_generation_prompt=True)
            for p in prompts]
        inputs = self.tokenizer(text, padding=True, add_special_tokens=False, return_tensors="pt").to("cuda")
        width = inputs.input_ids.shape[1]
        if width + limit > 2048:
            raise ValueError("Input exceeds the study budget")
        out = self.model.generate(**inputs, max_new_tokens=limit, do_sample=False,
                                  pad_token_id=self.tokenizer.pad_token_id, use_cache=True)
        ids = out[:, width:].cpu().tolist()
        eos = self.tokenizer.eos_token_id
        replies = []
        for row, mask in zip(ids, inputs.attention_mask.cpu().tolist()):
            tokens = row[:row.index(eos)+1] if eos in row else row
            replies.append(dict(raw=self.tokenizer.decode(tokens, skip_special_tokens=True),
                                input_tokens=sum(mask), output_tokens=len(tokens)))
        return replies, round(time.monotonic()-start, 4)

    def peak_mib(self):
        return round(torch.cuda.max_memory_allocated() / 2**20, 1)
