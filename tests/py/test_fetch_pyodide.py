"""src/design/tools/fetch-pyodide.sh --verify (BUG-146, AD): vendor/pyodide must hold exactly the manifest's files (+ README.md),
each with its pinned SHA-256: a changed, missing, added, symlinked or subfolder entry fails. Offline: the script runs in a
temporary tree with a tiny fake manifest (it resolves ROOT from its own path), so no network and no real Pyodide."""
import hashlib, os, shutil, subprocess, tempfile, unittest

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
SCRIPT = os.path.join(ROOT, "src", "design", "tools", "fetch-pyodide.sh")


def version():
    with open(SCRIPT, encoding="utf-8") as fh:
        for line in fh:
            if line.startswith("VERSION="):
                return line.split("=", 1)[1].strip().strip('"')
    raise AssertionError("no VERSION= in fetch-pyodide.sh")


class VerifyExact(unittest.TestCase):
    def setUp(self):
        self.root = tempfile.mkdtemp()
        tools = os.path.join(self.root, "src", "design", "tools")
        os.makedirs(tools)
        shutil.copy(SCRIPT, os.path.join(tools, "fetch-pyodide.sh"))
        self.dest = os.path.join(self.root, "vendor", "pyodide")
        os.makedirs(self.dest)
        files = {"pyodide.js": b"core\n", "LICENSE-pyodide.txt": b"MPL\n"}
        with open(os.path.join(tools, f"pyodide-{version()}.sha256"), "w", encoding="utf-8") as fh:
            for name, data in files.items():
                with open(os.path.join(self.dest, name), "wb") as f:
                    f.write(data)
                fh.write(f"{hashlib.sha256(data).hexdigest()}  {name}\n")
        with open(os.path.join(self.dest, "README.md"), "w", encoding="utf-8") as f:
            f.write("readme\n")

    def tearDown(self):
        shutil.rmtree(self.root, ignore_errors=True)

    def verify(self):
        p = subprocess.run(["bash", os.path.join(self.root, "src", "design", "tools", "fetch-pyodide.sh"), "--verify"],
                           capture_output=True, text=True, timeout=60)
        return p.returncode, p.stdout + p.stderr

    def test_exact_folder_passes(self):
        rc, out = self.verify()
        self.assertEqual(rc, 0, out)
        self.assertIn("nothing else", out)

    def test_added_file_fails(self):
        with open(os.path.join(self.dest, "extra.js"), "w", encoding="utf-8") as f:
            f.write("not in the manifest\n")
        rc, out = self.verify()
        self.assertNotEqual(rc, 0, out)
        self.assertIn("UNLISTED extra.js", out)

    def test_symlink_and_subfolder_fail(self):
        os.symlink(os.path.join(self.dest, "pyodide.js"), os.path.join(self.dest, "alias.js"))
        os.makedirs(os.path.join(self.dest, "sub"))
        rc, out = self.verify()
        self.assertNotEqual(rc, 0, out)
        self.assertIn("UNLISTED alias.js", out)
        self.assertIn("UNLISTED sub", out)

    def test_changed_and_missing_files_fail(self):
        with open(os.path.join(self.dest, "pyodide.js"), "ab") as f:
            f.write(b"x")
        os.remove(os.path.join(self.dest, "LICENSE-pyodide.txt"))
        rc, out = self.verify()
        self.assertNotEqual(rc, 0, out)
        self.assertIn("MISMATCH pyodide.js", out)
        self.assertIn("MISSING LICENSE-pyodide.txt", out)

    def test_symlinked_folder_is_looked_into(self):
        # lane worktrees symlink vendor/pyodide to main's tree: the check follows that link (find -H) and sees inside it
        real = os.path.join(self.root, "real-pyodide")
        os.rename(self.dest, real)
        os.symlink(real, self.dest)
        rc, out = self.verify()
        self.assertEqual(rc, 0, out)
        with open(os.path.join(real, "stray.txt"), "w", encoding="utf-8") as f:
            f.write("stray\n")
        rc, out = self.verify()
        self.assertNotEqual(rc, 0, out)
        self.assertIn("UNLISTED stray.txt", out)


if __name__ == "__main__":
    unittest.main()
