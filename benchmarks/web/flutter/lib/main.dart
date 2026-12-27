import 'dart:js_interop';

import 'package:material_ui/material_ui.dart';

@JS('window.atlasReport')
external JSFunction? get _report;

@JS('window.atlasScroll')
external set _scroll(JSFunction? callback);

const _paper = Color(0xfff4f6f8);
const _ink = Color(0xff172423);
const _muted = Color(0xff536765);
const _green = Color(0xff11574c);
const _stride = 56.0;

TextStyle _font(double size, double line, [Color color = _ink]) => TextStyle(
  fontFamily: 'Roboto',
  fontWeight: FontWeight.w400,
  fontSize: size,
  height: line / size,
  leadingDistribution: TextLeadingDistribution.even,
  letterSpacing: 0,
  color: color,
);

void main() {
  runApp(
    MaterialApp(
      debugShowCheckedModeBanner: false,
      scrollBehavior: const MaterialScrollBehavior().copyWith(
        scrollbars: false,
        overscroll: false,
      ),
      home: const Material(color: _paper, child: Atlas()),
    ),
  );
}

typedef _Entry = ({int id, String label});

class Atlas extends StatefulWidget {
  const Atlas({super.key});
  @override
  State<Atlas> createState() => _AtlasState();
}

class _AtlasState extends State<Atlas> {
  final _controller = ScrollController();
  final _mode = Uri.base.queryParameters['mode'];
  final _count = int.tryParse(Uri.base.queryParameters['count'] ?? '') ?? 1000;
  bool get _editor => _mode == 'editor';
  bool _open = false;
  bool _left = false;
  int _selected = 0;
  String _draft = '';
  String? _lastStatus;

  late final _all = List<_Entry>.generate(_editor ? _count - 1 : _count, (
    index,
  ) {
    final id = index + (_editor ? 2 : 1);
    final label = _editor ? 'Block' : 'Entry';
    return (id: id, label: '$label ${id.toString().padLeft(5, '0')}');
  }, growable: false);
  late List<_Entry> _matches = _all;
  late Widget _list = _makeList(_matches);

  @override
  void initState() {
    super.initState();
    _scroll = _controller.jumpTo.toJS;
  }

  @override
  void dispose() {
    _scroll = null;
    _controller.dispose();
    super.dispose();
  }

  void _input(String value) {
    setState(() {
      if (_editor) {
        _draft = value;
      } else {
        _matches = value.isEmpty
            ? _all
            : _all.where((e) => e.label.contains(value)).toList();
        _list = _makeList(_matches);
      }
    });
  }

  void _select(int id) => setState(() => _selected = _selected == id ? 0 : id);

  // Keep the list mounted when the preview, rail or selection changes.
  Widget _makeList(List<_Entry> entries) {
    Widget row(_Entry entry) => _Row(
      key: ValueKey(entry.id),
      entry: entry,
      onSelect: _editor ? null : _select,
    );
    if (_mode == 'eager') {
      return SingleChildScrollView(
        controller: _controller,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: entries.map(row).toList(),
        ),
      );
    }
    return ListView.builder(
      controller: _controller,
      padding: EdgeInsets.zero,
      itemCount: entries.length,
      itemExtent: _stride,
      scrollCacheExtent: const ScrollCacheExtent.pixels(6 * _stride),
      itemBuilder: (context, i) => row(entries[i]),
    );
  }

  Widget _preview() {
    final label = _editor
        ? (_draft.isEmpty ? 'Empty' : _draft)
        : _all[_selected == 0 ? 0 : _selected - 1].label;
    return ColoredBox(
      color: _paper,
      child: Align(
        alignment: Alignment.topCenter,
        child: Container(
          height: 144,
          padding: const EdgeInsets.all(16),
          alignment: Alignment.topLeft,
          decoration: BoxDecoration(
            color: Colors.white,
            borderRadius: BorderRadius.circular(14),
          ),
          child: Text(label, maxLines: 1, style: _font(16, 22)),
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final info = _editor
        ? '$_count blocks / $_draft'
        : '${_matches.length} entries / $_selected';
    final status = "${_open ? 'Open / ' : ''}$info / ${_left ? 'L' : 'R'}";
    if (_lastStatus != status) {
      _lastStatus = status;
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted && _lastStatus == status) {
          _report?.callAsFunction(null, status.toJS);
        }
      });
    }

    return Stack(
      children: [
        Positioned(
          top: 18,
          bottom: 0,
          left: _left ? 88 : 16,
          right: _left ? 16 : 88,
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              SizedBox(
                height: 34,
                child: Text(
                  _open ? 'Preview' : (_editor ? 'Notebook' : 'Field notes'),
                  style: _font(26, 34),
                ),
              ),
              const SizedBox(height: 4),
              SizedBox(
                height: 20,
                child: Text(status, maxLines: 1, style: _font(14, 20, _muted)),
              ),
              const SizedBox(height: 16),
              Container(
                height: 46,
                alignment: Alignment.centerLeft,
                padding: const EdgeInsets.symmetric(horizontal: 16),
                decoration: BoxDecoration(
                  color: const Color(0xffe4ebed),
                  borderRadius: BorderRadius.circular(14),
                ),
                child: TextField(
                  onChanged: _input,
                  autocorrect: false,
                  enableSuggestions: false,
                  style: _font(16, 22),
                  decoration: InputDecoration.collapsed(
                    hintText: _editor ? 'Edit first block' : 'Search entries',
                    hintStyle: _font(16, 22, _muted),
                  ),
                ),
              ),
              const SizedBox(height: 16),
              Expanded(
                child: Stack(
                  fit: StackFit.expand,
                  children: [
                    _Selection(id: _selected, child: _list),
                    if (_open) _preview(),
                  ],
                ),
              ),
            ],
          ),
        ),
        Positioned(
          top: 20,
          left: _left ? 16 : null,
          right: _left ? null : 16,
          child: Column(
            children: [
              _button(
                _open ? 'Back' : 'Open',
                const Color(0xff166356),
                Colors.white,
                () => setState(() => _open = !_open),
              ),
              const SizedBox(height: 12),
              _button(
                'Move',
                const Color(0xffdceae6),
                _green,
                () => setState(() => _left = !_left),
              ),
            ],
          ),
        ),
      ],
    );
  }
}

Widget _button(
  String label,
  Color background,
  Color foreground,
  VoidCallback onTap,
) => Semantics(
  button: true,
  child: GestureDetector(
    onTap: onTap,
    child: Container(
      width: 56,
      height: 48,
      alignment: Alignment.center,
      decoration: BoxDecoration(
        color: background,
        borderRadius: BorderRadius.circular(16),
      ),
      child: Text(label, style: _font(14, 20, foreground)),
    ),
  ),
);

// Only the old and new selections need to rebuild, even in the eager list.
class _Selection extends InheritedModel<int> {
  const _Selection({required this.id, required super.child});
  final int id;
  @override
  bool updateShouldNotify(_Selection oldWidget) => id != oldWidget.id;
  @override
  bool updateShouldNotifyDependent(
    _Selection oldWidget,
    Set<int> dependencies,
  ) => dependencies.contains(oldWidget.id) || dependencies.contains(id);
}

class _Row extends StatelessWidget {
  const _Row({super.key, required this.entry, required this.onSelect});
  final _Entry entry;
  final ValueChanged<int>? onSelect;

  @override
  Widget build(BuildContext context) {
    final selected =
        onSelect != null &&
        context
                .dependOnInheritedWidgetOfExactType<_Selection>(
                  aspect: entry.id,
                )
                ?.id ==
            entry.id;
    final card = Container(
      height: 50,
      alignment: Alignment.centerLeft,
      padding: const EdgeInsets.symmetric(horizontal: 16),
      decoration: BoxDecoration(
        color: selected ? const Color(0xffcdece1) : Colors.white,
        borderRadius: BorderRadius.circular(14),
      ),
      child: Text(entry.label, style: _font(16, 22, selected ? _green : _ink)),
    );
    return Padding(
      padding: const EdgeInsets.only(bottom: 6),
      child: onSelect == null
          ? card
          : Semantics(
              button: true,
              selected: selected,
              child: GestureDetector(
                onTap: () => onSelect!(entry.id),
                child: card,
              ),
            ),
    );
  }
}
