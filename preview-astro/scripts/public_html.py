"""Small HTML tree reader for the published static site."""
from html.parser import HTMLParser

VOID = {"br", "img", "meta", "link", "input", "hr", "source", "path", "wbr", "area", "base", "col", "embed", "param", "track"}

class Node:
    def __init__(self, tag="", attrs=()):
        self.tag, self.attrs, self.children = tag, dict(attrs), []
        self.parent = None
    def nodes(self):
        yield self
        for child in self.children:
            if isinstance(child, Node):
                yield from child.nodes()
    def classes(self):
        return set((self.attrs.get("class") or "").split())
    def parents(self):
        parent = self.parent
        while parent:
            yield parent
            parent = parent.parent
    def plain(self):
        return " ".join(" ".join(x.plain() if isinstance(x, Node) else x for x in self.children).split())

class Tree(HTMLParser):
    def __init__(self):
        super().__init__()
        self.root = Node()
        self.stack = [self.root]
    def handle_starttag(self, tag, attrs):
        node = Node(tag, attrs)
        node.parent = self.stack[-1]
        self.stack[-1].children.append(node)
        if tag not in VOID:
            self.stack.append(node)
    def handle_endtag(self, tag):
        for i in range(len(self.stack) - 1, 0, -1):
            if self.stack[i].tag == tag:
                del self.stack[i:]
                return
    def handle_startendtag(self, tag, attrs):
        self.handle_starttag(tag, attrs)
        self.handle_endtag(tag)
    def handle_data(self, text):
        self.stack[-1].children.append(text)
