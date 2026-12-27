import '@expo/metro-runtime'
import { registerRootComponent } from 'expo'
import { memo, useCallback, useLayoutEffect, useRef } from 'react'
import {
  FlatList,
  Pressable,
  ScrollView,
  type ScrollViewInstance,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native'
import {
  eager,
  editor,
  placeholder,
  stride,
  useAtlas,
  type Entry,
  type ListProps,
  type RowProps,
} from '../shared/model'

const Row = memo(function Row({ entry, active, select }: RowProps) {
  if (editor) {
    return (
      <View style={styles.row}>
        <Text style={styles.text}>{entry.label}</Text>
      </View>
    )
  }
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      style={active ? [styles.row, styles.selected] : styles.row}
      onPress={() => select(entry.id)}
    >
      <Text style={active ? [styles.text, styles.green] : styles.text}>{entry.label}</Text>
    </Pressable>
  )
})

const keyFor = (item: Entry) => String(item.id)
const layout = (_: unknown, index: number) => ({ index, length: stride, offset: index * stride })

const List = memo(function List({ entries, selected, select }: ListProps) {
  const scroll = useRef<ScrollViewInstance>(null)
  const list = useRef<FlatList<Entry>>(null)
  useLayoutEffect(() => {
    window.atlasScroll = offset => {
      if (eager) scroll.current!.scrollTo({ y: offset, animated: false })
      else list.current!.scrollToOffset({ offset, animated: false })
    }
  }, [])
  const renderItem = useCallback(
    ({ item }: { item: Entry }) => <Row entry={item} active={item.id === selected} select={select} />,
    [selected, select],
  )
  if (eager) {
    return (
      <ScrollView ref={scroll} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
        {entries.map(item => (
          <Row key={item.id} entry={item} active={item.id === selected} select={select} />
        ))}
      </ScrollView>
    )
  }
  return (
    <FlatList
      ref={list}
      data={entries}
      renderItem={renderItem}
      keyExtractor={keyFor}
      getItemLayout={layout}
      initialNumToRender={16}
      maxToRenderPerBatch={16}
      windowSize={3}
      updateCellsBatchingPeriod={0}
      scrollEventThrottle={1}
      showsVerticalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
    />
  )
})

function App() {
  const {
    title,
    status,
    value,
    setValue,
    entries,
    select,
    selected,
    open,
    setOpen,
    left,
    setLeft,
    detail,
  } = useAtlas()
  return (
    <View style={styles.screen}>
      <View style={[styles.main, left ? styles.shifted : styles.normal]}>
        <View style={styles.head}>
          <Text style={styles.title}>{title}</Text>
          <Text style={styles.status} numberOfLines={1}>
            {status}
          </Text>
          <TextInput
            style={styles.input}
            accessibilityLabel={placeholder}
            placeholder={placeholder}
            placeholderTextColor="#536765"
            autoCorrect={false}
            autoCapitalize="none"
            autoComplete="off"
            spellCheck={false}
            value={value}
            onChangeText={setValue}
          />
        </View>
        <List entries={entries} selected={selected} select={select} />
        {open && (
          <View style={styles.preview}>
            <View style={styles.card}>
              <Text style={styles.text}>{detail}</Text>
            </View>
          </View>
        )}
      </View>
      <View style={[styles.rail, left ? styles.left : styles.right]}>
        <Pressable accessibilityRole="button" style={styles.primary} onPress={() => setOpen(!open)}>
          <Text style={styles.white}>{open ? 'Back' : 'Open'}</Text>
        </Pressable>
        <Pressable accessibilityRole="button" style={styles.secondary} onPress={() => setLeft(!left)}>
          <Text style={[styles.label, styles.green]}>Move</Text>
        </Pressable>
      </View>
    </View>
  )
}

const surface = '#F4F6F8'
const text = { fontFamily: 'Roboto', fontSize: 16, color: '#172423' }
const label = { fontFamily: 'Roboto', fontSize: 14 }
const button = { height: 48, borderRadius: 16, alignItems: 'center', justifyContent: 'center' } as const
const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: surface },
  main: { position: 'absolute', top: 0, bottom: 0 },
  normal: { left: 16, right: 88 },
  shifted: { left: 88, right: 16 },
  head: { height: 154, paddingTop: 18 },
  title: { ...text, fontSize: 26, lineHeight: 34 },
  status: { ...label, lineHeight: 20, color: '#536765', marginTop: 4 },
  input: {
    ...text,
    height: 46,
    borderRadius: 14,
    backgroundColor: '#E4EBED',
    paddingHorizontal: 16,
    marginTop: 16,
  },
  row: {
    height: 50,
    marginBottom: stride - 50,
    backgroundColor: 'white',
    borderRadius: 14,
    paddingHorizontal: 16,
    justifyContent: 'center',
  },
  selected: { backgroundColor: '#CDECE1' },
  preview: { position: 'absolute', top: 154, bottom: 0, left: 0, right: 0, backgroundColor: surface },
  card: { height: 144, backgroundColor: 'white', borderRadius: 14, padding: 16 },
  rail: { position: 'absolute', width: 56, top: 20, gap: 12 },
  left: { left: 16 },
  right: { right: 16 },
  primary: { ...button, backgroundColor: '#166356' },
  secondary: { ...button, backgroundColor: '#DCEAE6' },
  green: { color: '#11574C' },
  white: { ...label, color: 'white' },
  label,
  text,
})

registerRootComponent(App)
