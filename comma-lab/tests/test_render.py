import unittest

import torch

from tools.render_probe import loss, render


class Rendering(unittest.TestCase):
    def test_margin(self):
        logits = torch.tensor([[5, 1], [0, 1], [1, 2], [0, 20]], dtype=torch.float32)
        obs = loss(logits[:, :, None, None], torch.zeros(4, 1, 1, dtype=torch.long), 'margin')
        self.assertAlmostEqual(obs.item(), (0 + 2 + 2 + 6) / 4)

    def test_forward_is_integral_and_backward_reaches_weights(self):
        net = torch.nn.Conv2d(5, 3, 1)
        x = render(net, torch.zeros(1, 2, 2, dtype=torch.uint8))
        self.assertEqual(tuple(x.shape), (1, 3, 874, 1164))
        self.assertTrue(torch.equal(x, x.byte().float()))
        x.mean().backward()
        self.assertGreater(net.weight.grad.abs().sum().item(), 0)
