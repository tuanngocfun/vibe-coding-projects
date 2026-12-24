"""BF16-only extension to the pilot adapter for Qwen3 non-thinking mode."""
import time
import torch
import transformers
from transformers import AutoModelForCausalLM, AutoTokenizer
from local_model import Local


class ProbeModel(Local):
    def __init__(self,path):
        start = time.monotonic()
        self.tokenizer = AutoTokenizer.from_pretrained(path,local_files_only=True,padding_side="left")
        self.model = AutoModelForCausalLM.from_pretrained(
            path,local_files_only=True,dtype=torch.bfloat16,attn_implementation="sdpa").eval()
        family = self.model.config.model_type
        if family not in ("qwen2","qwen3"):
            raise ValueError(family)
        if family == "qwen3":
            from functools import partial
            self.tokenizer.apply_chat_template = partial(self.tokenizer.apply_chat_template,enable_thinking=False)
        self.model.cuda()
        torch.cuda.synchronize()
        self.info = dict(model=path.parents[1].name,precision="BF16",thinking=False,
                         gpu=torch.cuda.get_device_name(),torch=torch.__version__,
                         transformers=transformers.__version__,cuda=torch.version.cuda,
                         load_seconds=round(time.monotonic()-start,3))
