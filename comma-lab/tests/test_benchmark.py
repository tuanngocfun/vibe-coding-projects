import tempfile
from pathlib import Path
import unittest
import zipfile

from tools.benchmark import variant, validate


class Controls(unittest.TestCase):
    def test_knobs(self):
        cmd = ('trunc(iw*0.45/2)*2:trunc(ih*0.45/2)*2 ultrafast -crf 30 '
               '-g 1 -bf 0 keyint=1:min-keyint=1:scenecut=0')
        self.assertEqual(variant(cmd, 'grid').replace('-crf 26', '-crf 30'), variant(cmd, 'grid30'))
        self.assertIn('-g 16 -bf 0 keyint=16:min-keyint=16:', variant(cmd, 'gop16'))
        with self.assertRaises(ValueError):
            variant(cmd + cmd, 'grid')
        with self.assertRaises(ValueError):
            variant('unrecognized', 'gop16')

    def test_archive_scope(self):
        with tempfile.TemporaryDirectory() as d:
            path = Path(d) / 'a.zip'
            for name in ['0.mkv', '../0.mkv', 'x/0.mkv']:
                with zipfile.ZipFile(path, 'w') as z:
                    z.writestr(name, b'video')
                if name == '0.mkv':
                    validate(path)
                else:
                    with self.assertRaises(ValueError):
                        validate(path)
            with zipfile.ZipFile(path, 'a') as z:
                z.writestr('0.mkv', b'video')
            with self.assertRaises(ValueError):
                validate(path)
